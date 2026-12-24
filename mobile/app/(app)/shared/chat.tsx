import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  Image,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  Send,
  ArrowLeft,
  MessageCircle,
  Check,
  CheckCheck,
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  RefreshCw,
  Phone,
  Video,
  Plus,
} from 'lucide-react-native';
import { apiFetch, getDefaultApiBaseUrl } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import {
  useChat,
  ChatContact,
  ChatMessageItem,
} from '../../../src/context/ChatContext';
import {
  Card,
  SearchBar,
  SpeechMicButton,
} from '../../../src/components/ui/Primitives';
import { useI18n } from '../../../src/i18n/I18nContext';
import { notify } from '../../../src/utils/feedback';

type ContactFilter = 'all' | 'unread' | 'online';

interface StagedAttachment {
  id: string;
  uri: string;
  name: string;
  mimeType: string;
  isImage: boolean;
}

function getContactName(c?: Partial<ChatContact> | null): string {
  if (!c) return 'Team Member';
  const full = `${c.first_name || ''} ${c.last_name || ''}`.trim();
  return full || c.email || `User #${c.id ?? ''}`;
}

function getContactInitials(c?: Partial<ChatContact> | null): string {
  const first = c?.first_name?.trim()?.charAt(0) || '';
  const last = c?.last_name?.trim()?.charAt(0) || '';
  const combined = `${first}${last}`.toUpperCase();
  return combined || (c?.email?.trim()?.charAt(0) || 'U').toUpperCase();
}

function resolveMediaUrl(rawPath?: string | null): string | null {
  const clean = rawPath?.trim();
  if (!clean || clean === 'uploading...') return null;
  if (clean.startsWith('http')) return clean;
  return `${getDefaultApiBaseUrl()}/${clean.replace(/^\/?(?:api\/)?/, '')}`;
}

function isImageAttachment(fileName?: string | null): boolean {
  if (!fileName) return false;
  return /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName.trim());
}

function formatChatTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatMessageBubbleTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function TeamChatScreen() {
  const { t: _t, isRTL } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ userId?: string }>();
  const {
    socket,
    socketConnected,
    contacts,
    contactsLoading,
    totalUnreadCount,
    onlineUserIds,
    refreshContacts,
    setActivePartnerId,
    markContactReadLocal,
    emitTyping,
    initiateCall,
  } = useChat();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('all');
  const [activeContact, setActiveContact] = useState<ChatContact | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);

  const listRef = useRef<FlatList<ChatMessageItem> | null>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partnerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeContactIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessageItem[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const idStr = activeContact?.id != null ? String(activeContact.id) : null;
    activeContactIdRef.current = idStr;
    setActivePartnerId(idStr);
    return () => {
      setActivePartnerId(null);
    };
  }, [activeContact?.id, setActivePartnerId]);

  const loadHistory = useCallback(
    async (partner: ChatContact) => {
      setLoadingHistory(true);
      setPartnerTyping(false);
      try {
        const res = await apiFetch(`/chat?action=history&user_id=${encodeURIComponent(String(partner.id))}`);
        if (res?.success && Array.isArray(res.data)) {
          setMessages(res.data);
          markContactReadLocal(partner.id);
        }
      } catch {
        // ignore transient error
      } finally {
        setLoadingHistory(false);
      }
    },
    [markContactReadLocal]
  );

  const handleOpenContact = useCallback(
    (contact: ChatContact) => {
      setActiveContact(contact);
      setDraft('');
      setStagedAttachments([]);
      void loadHistory(contact);
    },
    [loadHistory]
  );

  // Support deep link /(app)/shared/chat?userId=123
  useEffect(() => {
    if (!params.userId || !contacts.length) return;
    const match = contacts.find((c) => String(c.id) === String(params.userId));
    if (match && String(activeContact?.id) !== String(match.id)) {
      handleOpenContact(match);
    }
  }, [params.userId, contacts, activeContact?.id, handleOpenContact]);

  // Real-time Socket.IO event handlers for active thread
  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (msg: ChatMessageItem) => {
      const partnerId = activeContactIdRef.current;
      const myId = user?.id != null ? String(user.id) : '';
      if (!partnerId || !msg) return;

      const sId = String(msg.sender_id);
      const rId = String(msg.receiver_id);
      const belongsToThread =
        (sId === partnerId && rId === myId) || (sId === myId && rId === partnerId);

      if (!belongsToThread) return;

      setMessages((prev) => {
        if (prev.some((m) => String(m.id) === String(msg.id))) return prev;
        const incomingText = (msg.message || '').trim();
        const incomingAtt = msg.attachment_name || '';
        const tempIndex = prev.findIndex(
          (m) =>
            String(m.id).startsWith('temp-') &&
            String(m.sender_id) === sId &&
            (m.message || '').trim() === incomingText &&
            (m.attachment_name || '') === incomingAtt
        );
        if (tempIndex !== -1) {
          return prev.map((m, idx) => (idx === tempIndex ? msg : m));
        }
        return [...prev, msg];
      });

      if (sId === partnerId) {
        setPartnerTyping(false);
        markContactReadLocal(partnerId);
        void apiFetch('/chat?action=mark_read', {
          method: 'POST',
          body: JSON.stringify({ sender_id: partnerId }),
        }).catch(() => {});
      }
    };

    const handleMessageRead = (data: { reader_id?: number | string }) => {
      const partnerId = activeContactIdRef.current;
      const myId = user?.id != null ? String(user.id) : '';
      if (!partnerId || String(data?.reader_id) !== partnerId) return;
      setMessages((prev) =>
        prev.map((m) => (String(m.sender_id) === myId ? { ...m, is_read: 1 } : m))
      );
    };

    const handleTyping = (data: { from?: number | string; isTyping?: boolean }) => {
      const partnerId = activeContactIdRef.current;
      if (partnerId && String(data?.from) === partnerId) {
        setPartnerTyping(Boolean(data?.isTyping));
        if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
        if (data?.isTyping) {
          partnerTypingTimeoutRef.current = setTimeout(() => {
            setPartnerTyping(false);
          }, 4000);
        }
      }
    };

    socket.on('new_message', handleNewMessage);
    socket.on('message_read', handleMessageRead);
    socket.on('typing', handleTyping);

    return () => {
      if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
      socket.off('new_message', handleNewMessage);
      socket.off('message_read', handleMessageRead);
      socket.off('typing', handleTyping);
    };
  }, [socket, user?.id, markContactReadLocal]);

  // Delta sync fallback ONLY when Socket.IO is disconnected while inside a thread
  useEffect(() => {
    if (!activeContact || socketConnected) return;
    const partnerId = String(activeContact.id);
    const myId = user?.id != null ? String(user.id) : '';

    const timer = setInterval(async () => {
      const numericIds = messagesRef.current
        .map((m) => Number(m.id))
        .filter((n) => Number.isFinite(n) && n > 0);
      const lastId = numericIds.length > 0 ? Math.max(...numericIds) : 0;
      try {
        const res = await apiFetch(`/chat?action=sync&last_id=${lastId}`);
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const relevant = (res.data as ChatMessageItem[]).filter((m) => {
            const s = String(m.sender_id);
            const r = String(m.receiver_id);
            return (s === partnerId && r === myId) || (s === myId && r === partnerId);
          });
          if (relevant.length > 0) {
            setMessages((prev) => {
              const next = [...prev];
              for (const m of relevant) {
                if (!next.some((ex) => String(ex.id) === String(m.id))) {
                  next.push(m);
                }
              }
              return next;
            });
            if (relevant.some((m) => String(m.sender_id) === partnerId)) {
              void apiFetch('/chat?action=mark_read', {
                method: 'POST',
                body: JSON.stringify({ sender_id: partnerId }),
              }).catch(() => {});
            }
          }
        }
      } catch {
        // ignore fallback transient errors
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [activeContact, socketConnected, user?.id]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeContact) return;
    emitTyping(activeContact.id, true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      emitTyping(activeContact.id, false);
    }, 2000);
  };

  const pickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        notify(_t('Permission Needed'), _t('Please allow photo library access to send images.'));
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 0.75,
      });
      if (res.canceled || !res.assets?.length) return;
      const items: StagedAttachment[] = res.assets.map((asset, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        uri: asset.uri,
        name: asset.fileName || `photo_${Date.now()}_${idx}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        isImage: true,
      }));
      setStagedAttachments((prev) => [...prev, ...items]);
    } catch {
      notify(_t('Error'), _t('Unable to open image picker.'));
    }
  };

  const pickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const items: StagedAttachment[] = res.assets.map((asset, idx) => {
        const name = asset.name || `file_${Date.now()}_${idx}`;
        const mime = asset.mimeType || 'application/octet-stream';
        return {
          id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          uri: asset.uri,
          name,
          mimeType: mime,
          isImage: isImageAttachment(name) || mime.startsWith('image/'),
        };
      });
      setStagedAttachments((prev) => [...prev, ...items]);
    } catch {
      notify(_t('Error'), _t('Unable to open file picker.'));
    }
  };

  const handleSend = async () => {
    if (!activeContact || sending) return;
    const text = draft.trim();
    if (!text && stagedAttachments.length === 0) return;

    const queuedAttachments = [...stagedAttachments];
    setDraft('');
    setStagedAttachments([]);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    emitTyping(activeContact.id, false);
    setSending(true);

    const itemsToSend: (StagedAttachment | null)[] =
      queuedAttachments.length > 0 ? queuedAttachments : [null];

    try {
      for (let i = 0; i < itemsToSend.length; i++) {
        const att = itemsToSend[i];
        const msgText = i === 0 ? text : '';
        const tempId = `temp-${Date.now()}-${i}`;
        const optimistic: ChatMessageItem = {
          id: tempId,
          sender_id: user?.id ?? '',
          receiver_id: activeContact.id,
          message: msgText,
          attachment_name: att?.name || null,
          attachment_path: att ? 'uploading...' : null,
          is_read: 0,
          created_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, optimistic]);

        const fd = new FormData();
        fd.append('receiver_id', String(activeContact.id));
        fd.append('message', msgText);
        if (att) {
          fd.append('attachment', {
            uri: att.uri,
            name: att.name,
            type: att.mimeType,
          } as any);
        }

        const res = await apiFetch('/chat?action=message', {
          method: 'POST',
          body: fd,
          timeoutMs: 30000,
        });

        if (res?.success && res.data) {
          const serverMsg = res.data as ChatMessageItem;
          setMessages((prev) =>
            prev.some((m) => String(m.id) === String(serverMsg.id))
              ? prev.filter((m) => String(m.id) !== tempId)
              : prev.map((m) => (String(m.id) === tempId ? serverMsg : m))
          );
        } else {
          setMessages((prev) => prev.filter((m) => String(m.id) !== tempId));
          notify(_t('Send Failed'), res?.error || _t('Could not send message.'));
        }
      }
      void refreshContacts(true);
    } catch (err: any) {
      notify(_t('Send Failed'), err?.message || _t('Network error sending message.'));
    } finally {
      setSending(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (filter === 'unread' && !(Number(c.unread_count) > 0)) return false;
      if (filter === 'online' && !onlineUserIds.has(String(c.id))) return false;
      if (!q) return true;
      const name = getContactName(c).toLowerCase();
      const roleStr = String(c.role || '').toLowerCase();
      const emailStr = String(c.email || '').toLowerCase();
      return name.includes(q) || roleStr.includes(q) || emailStr.includes(q);
    });
  }, [contacts, search, filter, onlineUserIds]);

  const filterCounts = useMemo(
    () => ({
      all: contacts.length,
      unread: contacts.filter((c) => Number(c.unread_count) > 0).length,
      online: contacts.filter((c) => onlineUserIds.has(String(c.id))).length,
    }),
    [contacts, onlineUserIds]
  );

  // Active Direct Message Conversation View
  if (activeContact) {
    const partnerOnline = onlineUserIds.has(String(activeContact.id));
    const partnerPhoto = resolveMediaUrl(activeContact.profile_photo);

    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 54 : 84}
        style={{ flex: 1, backgroundColor: colors.bg }}
      >
        {/* Thread Top Bar */}
        <View
          style={{
            paddingHorizontal: 12,
            paddingVertical: 10,
            backgroundColor: colors.card,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <TouchableOpacity
            onPress={() => {
              setActiveContact(null);
              setMessages([]);
              void refreshContacts(true);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              backgroundColor: colors.cardMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ArrowLeft size={18} color={colors.text} />
          </TouchableOpacity>

          <View style={{ position: 'relative' }}>
            {partnerPhoto ? (
              <Image
                source={{ uri: partnerPhoto }}
                style={{ width: 38, height: 38, borderRadius: 19 }}
              />
            ) : (
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: colors.accentBg,
                  borderWidth: 1,
                  borderColor: colors.accentBorder,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.accent }}>
                  {getContactInitials(activeContact)}
                </Text>
              </View>
            )}
            {partnerOnline ? (
              <View
                style={{
                  position: 'absolute',
                  bottom: 0,
                  right: 0,
                  width: 11,
                  height: 11,
                  borderRadius: 6,
                  backgroundColor: colors.success,
                  borderWidth: 2,
                  borderColor: colors.card,
                }}
              />
            ) : null}
          </View>

          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
              {getContactName(activeContact)}
            </Text>
            <Text
              style={{
                fontSize: 11.5,
                fontWeight: partnerTyping ? '700' : '500',
                color: partnerTyping ? colors.success : colors.textMuted,
              }}
              numberOfLines={1}
            >
              {partnerTyping
                ? _t('typing...')
                : partnerOnline
                ? `${activeContact.role || 'Team'} · ${_t('Online')}`
                : activeContact.role === 'Superadmin'
                ? _t('Platform Superadmin')
                : activeContact.role || _t('Team Member')}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              onPress={() => void initiateCall(activeContact, false)}
              accessibilityLabel={_t('Voice Call')}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: colors.cardMuted,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Phone size={16} color={colors.success} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void initiateCall(activeContact, true)}
              accessibilityLabel={_t('Video Call')}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: colors.cardMuted,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Video size={16} color={colors.accent} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Message List */}
        {loadingHistory && messages.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t('Loading messages...')}</Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item, idx) => String(item.id || idx)}
            contentContainerStyle={{ padding: 14, gap: 8, flexGrow: 1 }}
            onContentSizeChange={() => {
              if (messages.length > 0) {
                listRef.current?.scrollToEnd({ animated: false });
              }
            }}
            ListEmptyComponent={
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 8 }}>
                <MessageCircle size={32} color={colors.textSubtle} />
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                  {_t('Start a conversation')}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', maxWidth: 240 }}>
                  {_t('Send a direct message or attachment to')} {getContactName(activeContact)}.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isMine = String(item.sender_id) === String(user?.id);
              const attUrl = resolveMediaUrl(item.attachment_path);
              const attIsImg = isImageAttachment(item.attachment_name);
              const isRead = Number(item.is_read) === 1;

              return (
                <View style={{ alignSelf: isMine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
                  <View
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      borderRadius: 14,
                      borderBottomRightRadius: isMine ? 4 : 14,
                      borderBottomLeftRadius: isMine ? 14 : 4,
                      backgroundColor: isMine ? colors.primary : colors.card,
                      borderWidth: isMine ? 0 : 1,
                      borderColor: colors.border,
                      gap: 6,
                    }}
                  >
                    {attUrl && attIsImg ? (
                      <TouchableOpacity
                        activeOpacity={0.9}
                        onPress={() => void Linking.openURL(attUrl)}
                      >
                        <Image
                          source={{ uri: attUrl }}
                          style={{
                            width: 210,
                            height: 150,
                            borderRadius: 10,
                            backgroundColor: colors.cardMuted,
                          }}
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    ) : item.attachment_name ? (
                      <TouchableOpacity
                        disabled={!attUrl}
                        onPress={() => attUrl && void Linking.openURL(attUrl)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                          borderRadius: 8,
                          backgroundColor: isMine ? 'rgba(255,255,255,0.14)' : colors.cardMuted,
                        }}
                      >
                        <FileText size={14} color={isMine ? colors.primaryText : colors.accent} />
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '600',
                            color: isMine ? colors.primaryText : colors.text,
                            maxWidth: 180,
                          }}
                          numberOfLines={1}
                        >
                          {item.attachment_name}
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    {item.message ? (
                      <Text
                        style={{
                          fontSize: 13.5,
                          lineHeight: 19,
                          color: isMine ? colors.primaryText : colors.text,
                        }}
                      >
                        {item.message}
                      </Text>
                    ) : null}

                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          color: isMine ? 'rgba(255,255,255,0.7)' : colors.textSubtle,
                        }}
                      >
                        {formatMessageBubbleTime(item.created_at)}
                      </Text>
                      {isMine ? (
                        isRead ? (
                          <CheckCheck size={13} color="#34D399" />
                        ) : (
                          <Check size={12} color="rgba(255,255,255,0.7)" />
                        )
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            }}
          />
        )}

        {/* WhatsApp-Style Multi-Image & Attachment Thumbnail Preview Strip */}
        {stagedAttachments.length > 0 ? (
          <View
            style={{
              paddingVertical: 8,
              backgroundColor: colors.cardMuted,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={stagedAttachments}
              keyExtractor={(att) => att.id}
              contentContainerStyle={{ paddingHorizontal: 12, gap: 10, alignItems: 'center' }}
              renderItem={({ item: att }) => (
                <View
                  style={{
                    position: 'relative',
                    width: att.isImage ? 76 : 140,
                    height: 76,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    overflow: 'hidden',
                  }}
                >
                  {att.isImage ? (
                    <Image source={{ uri: att.uri }} style={{ width: 76, height: 76 }} resizeMode="cover" />
                  ) : (
                    <View style={{ flex: 1, padding: 8, justifyContent: 'space-between' }}>
                      <View
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          backgroundColor: colors.accentBg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <FileText size={14} color={colors.accent} />
                      </View>
                      <Text style={{ fontSize: 11, fontWeight: '600', color: colors.text }} numberOfLines={2}>
                        {att.name}
                      </Text>
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() =>
                      setStagedAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                    style={{
                      position: 'absolute',
                      top: 4,
                      right: 4,
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: 'rgba(0,0,0,0.68)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              )}
              ListFooterComponent={
                <TouchableOpacity
                  onPress={() => void pickPhoto()}
                  style={{
                    width: 64,
                    height: 76,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderStyle: 'dashed',
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                  }}
                >
                  <Plus size={18} color={colors.accent} />
                  <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted }}>
                    {_t('Add')}
                  </Text>
                </TouchableOpacity>
              }
            />
          </View>
        ) : null}

        {/* Composer */}
        <View
          style={{
            paddingHorizontal: 10,
            paddingTop: 8,
            paddingBottom: Math.max(8, insets.bottom),
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <TouchableOpacity
            onPress={() => void pickPhoto()}
            accessibilityLabel={_t('Attach photo')}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.cardMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ImageIcon size={17} color={colors.accent} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => void pickDocument()}
            accessibilityLabel={_t('Attach file')}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.cardMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Paperclip size={17} color={colors.textMuted} />
          </TouchableOpacity>

          <View
            style={{
              flex: 1,
              minHeight: 40,
              maxHeight: 100,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.bg,
              flexDirection: 'row',
              alignItems: 'center',
              paddingLeft: 12,
              paddingRight: 4,
              gap: 4,
            }}
          >
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={handleDraftChange}
              multiline
              placeholder={_t('Type a message...')}
              placeholderTextColor={colors.textSubtle}
              style={{
                flex: 1,
                minHeight: 38,
                maxHeight: 92,
                paddingVertical: 8,
                fontSize: 13.5,
                color: colors.text,
                textAlign: isRTL ? 'right' : 'left',
              }}
            />
            <SpeechMicButton
              fieldId="team-chat-composer"
              value={draft}
              onChangeText={handleDraftChange}
              onFocusInput={() => inputRef.current?.focus()}
            />
          </View>

          <TouchableOpacity
            onPress={() => void handleSend()}
            disabled={sending || (!draft.trim() && stagedAttachments.length === 0)}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor:
                draft.trim() || stagedAttachments.length > 0 ? colors.primary : colors.cardMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Send
              size={16}
              color={draft.trim() || stagedAttachments.length > 0 ? colors.primaryText : colors.textSubtle}
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    );
  }

  // Contacts / Conversations Inbox View
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={filteredContacts}
        keyExtractor={(item) => String(item.id)}
        refreshControl={
          <RefreshControl
            refreshing={contactsLoading}
            onRefresh={() => void refreshContacts(false)}
          />
        }
        contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 28 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 4 }}>
            {/* Status & Summary Header Card */}
            <Card style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                    {_t('Team Chat & DMs')}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                    {totalUnreadCount > 0
                      ? `${totalUnreadCount} ${_t('unread messages')}`
                      : _t('Real-time messaging across your organization')}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: socketConnected ? colors.successBg : colors.warningBg,
                    }}
                  >
                    <View
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 4,
                        backgroundColor: socketConnected ? colors.success : colors.warning,
                      }}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: socketConnected ? colors.success : colors.warning,
                      }}
                    >
                      {socketConnected ? _t('Socket Live') : _t('Connecting')}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => void refreshContacts(false)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.cardMuted,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <RefreshCw size={14} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              </View>

              <SearchBar
                value={search}
                onChangeText={setSearch}
                placeholder={_t('Search teammate or role...')}
              />

              {/* Filter Chips: All / Unread / Online */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(
                  [
                    { key: 'all', label: `${_t('All')} (${filterCounts.all})` },
                    { key: 'unread', label: `${_t('Unread')} (${filterCounts.unread})` },
                    { key: 'online', label: `${_t('Online')} (${filterCounts.online})` },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <TouchableOpacity
                      key={tab.key}
                      onPress={() => setFilter(tab.key)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 999,
                        backgroundColor: active ? colors.primary : colors.cardMuted,
                        borderWidth: 1,
                        borderColor: active ? colors.primary : colors.border,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '700',
                          color: active ? colors.primaryText : colors.textMuted,
                        }}
                      >
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Card>
          </View>
        }
        ListEmptyComponent={
          <Card style={{ alignItems: 'center', paddingVertical: 36, gap: 8 }}>
            <MessageCircle size={30} color={colors.textSubtle} />
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
              {contactsLoading ? _t('Loading contacts...') : _t('No matching teammates')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {filter !== 'all'
                ? _t('Try switching back to the All tab.')
                : _t('Pull down to refresh your organization directory.')}
            </Text>
          </Card>
        }
        renderItem={({ item }) => {
          const isOnline = onlineUserIds.has(String(item.id));
          const unread = Number(item.unread_count) || 0;
          const photoUrl = resolveMediaUrl(item.profile_photo);

          return (
            <TouchableOpacity activeOpacity={0.82} onPress={() => handleOpenContact(item)}>
              <Card
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 12,
                  borderLeftWidth: unread > 0 ? 3.5 : 1,
                  borderLeftColor: unread > 0 ? colors.accent : colors.border,
                }}
              >
                <View style={{ position: 'relative' }}>
                  {photoUrl ? (
                    <Image
                      source={{ uri: photoUrl }}
                      style={{ width: 44, height: 44, borderRadius: 22 }}
                    />
                  ) : (
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: isOnline ? colors.successBg : colors.accentBg,
                        borderWidth: 1,
                        borderColor: isOnline ? colors.successBorder : colors.accentBorder,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: '800',
                          color: isOnline ? colors.success : colors.accent,
                        }}
                      >
                        {getContactInitials(item)}
                      </Text>
                    </View>
                  )}
                  {isOnline ? (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 0,
                        right: 0,
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor: colors.success,
                        borderWidth: 2,
                        borderColor: colors.card,
                      }}
                    />
                  ) : null}
                </View>

                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text, flex: 1 }} numberOfLines={1}>
                      {getContactName(item)}
                    </Text>
                    {item.last_message_time ? (
                      <Text style={{ fontSize: 11, color: unread > 0 ? colors.accent : colors.textSubtle, fontWeight: unread > 0 ? '700' : '500' }}>
                        {formatChatTime(item.last_message_time)}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 12, color: colors.textMuted, flex: 1 }} numberOfLines={1}>
                      {item.last_message
                        ? item.last_message
                        : item.role === 'Superadmin'
                        ? _t('Platform Superadmin')
                        : item.role || _t('Team member')}
                    </Text>
                    {unread > 0 ? (
                      <View
                        style={{
                          minWidth: 20,
                          height: 20,
                          borderRadius: 10,
                          paddingHorizontal: 6,
                          backgroundColor: colors.accent,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                          {unread > 99 ? '99+' : unread}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}
