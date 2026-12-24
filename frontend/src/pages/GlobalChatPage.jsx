import React, { useState, useEffect, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import { 
  Search, Send, Info, X, Check, CheckCheck, Paperclip, 
  FileText, Image as ImageIcon, Phone, Video as VideoIcon, 
  ChevronLeft, Smile, Mic, MoreVertical, CircleDashed, 
  MessageSquarePlus, Lock, Download, ExternalLink, ShieldCheck, 
  Users, CheckCircle2, Copy, Plus
} from 'lucide-react';
import { apiBaseUrl } from '../utils/env.js';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n/I18nContext';

const QUICK_EMOJIS = [
  '😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', 
  '😇', '🙂', '😉', '😍', '🥰', '😘', '😋', '😎', 
  '🥳', '😏', '👍', '👎', '👏', '🙌', '🙏', '🤝', 
  '🔥', '⭐', '🎉', '🚀', '💼', '📊', '📞', '✉️', 
  '💡', '✅', '❌', '⚠️', '❤️', '💯', '✨', '☕'
];

const GlobalChatPage = () => {
  const { t: _t } = useI18n();
  const { user: currentUser } = useAuth();
  const { setCallState, setCallData, socket } = useOutletContext() || {};
  
  const [contacts, setContacts] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all', 'unread', 'online'
  const [loading, setLoading] = useState(true);
  
  const [activeChatUser, setActiveChatUser] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [attachments, setAttachments] = useState([]);
  
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchTerm, setInChatSearchTerm] = useState('');
  const [showLeftMenu, setShowLeftMenu] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const photoInputRef = useRef(null);
  const textareaRef = useRef(null);
  const activeChatUserRef = useRef(activeChatUser);
  const typingTimeoutRef = useRef(null);
  const partnerTypingTimeoutRef = useRef(null);
  const contactsRef = useRef(contacts);
  const sendingRef = useRef(false);
  const mediaRecorderRef = useRef(null);
  const voiceChunksRef = useRef([]);
  const voiceTimerRef = useRef(null);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  useEffect(() => {
    // Override .page-content layout while WhatsApp chat is open to occupy 100% full height
    const style = document.createElement('style');
    style.innerHTML = `
      .page-content {
        padding: 0 !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
        height: 100% !important;
        background: #f0f2f5 !important;
      }
      .whatsapp-scroll::-webkit-scrollbar {
        width: 6px !important;
      }
      .whatsapp-scroll::-webkit-scrollbar-thumb {
        background: rgba(11, 20, 26, 0.2) !important;
        border-radius: 4px !important;
      }
      .whatsapp-scroll::-webkit-scrollbar-track {
        background: transparent !important;
      }
    `;
    document.head.appendChild(style);

    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      document.head.removeChild(style);
    };
  }, []);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const fetchContacts = async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/chat?action=contacts`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('crm_token')}` }
      });
      const data = await res.json();
      if (data.success && data.data) {
        setContacts(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch chat contacts:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchHistory = async (userId) => {
    try {
      const res = await fetch(`${apiBaseUrl}/chat?action=history&user_id=${userId}`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('crm_token')}` }
      });
      const data = await res.json();
      if (data.success) {
        setMessages(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch chat history:', err);
    }
  };

  useEffect(() => {
    fetchContacts();
  }, []);

  useEffect(() => {
    activeChatUserRef.current = activeChatUser;
    setPartnerTyping(false);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setInChatSearchOpen(false);
    setInChatSearchTerm('');
    if (activeChatUser) {
      fetchHistory(activeChatUser.id);
      // Mark read locally in contacts count
      setContacts(prev => prev.map(c => String(c.id) === String(activeChatUser.id) ? { ...c, unread_count: 0 } : c));
    }
  }, [activeChatUser]);

  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (message) => {
      const currentActiveUser = activeChatUserRef.current;
      const myId = currentUser?.id != null ? String(currentUser.id) : '';
      const senderId = String(message.sender_id);
      const receiverId = String(message.receiver_id);
      const isInActiveThread = currentActiveUser && (
        (senderId === String(currentActiveUser.id) && receiverId === myId) ||
        (senderId === myId && receiverId === String(currentActiveUser.id))
      );

      if (isInActiveThread) {
        setMessages(prev => {
          if (prev.some(m => String(m.id) === String(message.id))) return prev;

          const incomingText = (message.message || '').trim();
          const incomingAtt = message.attachment_name || '';
          const tempIndex = prev.findIndex(m =>
            String(m.id).startsWith('temp-') &&
            (m.message || '').trim() === incomingText &&
            (m.attachment_name || '') === incomingAtt &&
            String(m.sender_id) === senderId
          );

          if (tempIndex !== -1) {
            return prev.map((m, idx) => idx === tempIndex ? message : m);
          }
          return [...prev, message];
        });

        if (senderId === String(currentActiveUser.id)) {
          setPartnerTyping(false);
          fetch(`${apiBaseUrl}/chat?action=mark_read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${localStorage.getItem('crm_token')}`
            },
            body: JSON.stringify({ sender_id: currentActiveUser.id })
          }).catch(err => console.warn('Failed to send read receipt:', err));
        }
      } else if (senderId !== myId) {
        setContacts(prev => prev.map(c => {
          if (String(c.id) === senderId) {
            return {
              ...c,
              unread_count: (c.unread_count || 0) + 1,
              last_message_time: message.created_at,
              last_message: message.message || message.attachment_name
            };
          }
          return c;
        }));
      }

      setContacts(prev => prev.map(c => {
        if (String(c.id) === senderId || String(c.id) === receiverId) {
          return {
            ...c,
            last_message_time: message.created_at,
            last_message: message.message || message.attachment_name
          };
        }
        return c;
      }));
    };

    const handleMessageRead = (data) => {
      const currentActiveUser = activeChatUserRef.current;
      if (currentActiveUser && String(data.reader_id) === String(currentActiveUser.id)) {
        setMessages(prev => prev.map(m => {
          if (String(m.sender_id) === String(currentUser?.id)) {
            return { ...m, is_read: 1 };
          }
          return m;
        }));
      }
    };

    const handleTyping = (data) => {
      const currentActiveUser = activeChatUserRef.current;
      if (currentActiveUser && String(data.from) === String(currentActiveUser.id)) {
        setPartnerTyping(Boolean(data.isTyping));
        if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
        if (data.isTyping) {
          partnerTypingTimeoutRef.current = setTimeout(() => {
            setPartnerTyping(false);
          }, 4000);
        }
      }
    };

    const handleUserOnline = (data) => {
      setContacts(prev => prev.map(c => String(c.id) === String(data.userId) ? { ...c, isOnline: true } : c));
    };

    const handleUserOffline = (data) => {
      setContacts(prev => prev.map(c => String(c.id) === String(data.userId) ? { ...c, isOnline: false } : c));
    };

    socket.on('new_message', handleNewMessage);
    socket.on('message_read', handleMessageRead);
    socket.on('typing', handleTyping);
    socket.on('user_online', handleUserOnline);
    socket.on('user_offline', handleUserOffline);

    return () => {
      if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
      socket.off('new_message', handleNewMessage);
      socket.off('message_read', handleMessageRead);
      socket.off('typing', handleTyping);
      socket.off('user_online', handleUserOnline);
      socket.off('user_offline', handleUserOffline);
    };
  }, [currentUser, socket]);

  const handleCallInitiate = async (isVideo) => {
    if (!activeChatUser) return;
    if (setCallState && setCallData) {
      setCallState('dialing');
      setCallData({
        peerId: activeChatUser.id,
        peerName: `${activeChatUser.first_name} ${activeChatUser.last_name}`,
        isVideo,
        isIncoming: false,
        callerName: currentUser ? `${currentUser.first_name} ${currentUser.last_name}` : 'Someone'
      });

      // Automatically send a chat message indicating a call was started
      try {
        const formData = new FormData();
        formData.append('receiver_id', activeChatUser.id);
        formData.append('message', isVideo ? '📹 Video call initiated' : '📞 Voice call initiated');
        
        const res = await fetch(`${apiBaseUrl}/chat?action=message`, {
          method: 'POST',
          headers: { 
            'Authorization': `Bearer ${localStorage.getItem('crm_token')}` 
          },
          body: formData
        });
        const data = await res.json();
        if (data.success) {
          setMessages(prev => [...prev, data.data]);
        }
      } catch (err) {
        console.error('Failed to send call notification message:', err);
      }
    }
  };

  const handleTextareaChange = (e) => {
    setMessageText(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 130) + 'px';

    if (socket && activeChatUser) {
      socket.emit('typing', { to: String(activeChatUser.id), isTyping: true });

      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing', { to: String(activeChatUser.id), isTyping: false });
      }, 2000);
    }
  };

  const addSelectedFiles = (fileList) => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;
    const mapped = picked.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      isImage: isImageFile(file.name) || (file.type || '').startsWith('image/'),
      previewUrl: isImageFile(file.name) || (file.type || '').startsWith('image/')
        ? URL.createObjectURL(file)
        : null,
    }));
    setAttachments(prev => [...prev, ...mapped]);
    setShowAttachMenu(false);
  };

  const removeAttachment = (attId) => {
    setAttachments(prev => {
      const target = prev.find(a => a.id === attId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(a => a.id !== attId);
    });
  };

  const clearAttachments = () => {
    setAttachments(prev => {
      prev.forEach(a => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
      return [];
    });
  };

  const sendSinglePayload = async (targetUser, textForItem, attachmentFile, previewUrl = null, idx = 0) => {
    const cleanText = String(textForItem || '').trim();
    if (!cleanText && !attachmentFile) return;

    const tempId = `temp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const tempMsg = {
      id: tempId,
      sender_id: currentUser.id,
      receiver_id: targetUser.id,
      message: cleanText,
      created_at: new Date().toISOString(),
      attachment_name: attachmentFile ? attachmentFile.name : null,
      attachment_path: attachmentFile ? 'uploading...' : null
    };
    setMessages(prev => [...prev, tempMsg]);

    try {
      const formData = new FormData();
      formData.append('receiver_id', targetUser.id);
      formData.append('message', cleanText);
      if (attachmentFile) {
        formData.append('attachment', attachmentFile);
      }

      const res = await fetch(`${apiBaseUrl}/chat?action=message`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('crm_token')}`
        },
        body: formData
      });
      const data = await res.json();
      if (data.success && data.data) {
        const serverMsg = data.data;
        setMessages(prev =>
          prev.some(m => String(m.id) === String(serverMsg.id))
            ? prev.filter(m => String(m.id) !== tempId)
            : prev.map(m => String(m.id) === tempId ? serverMsg : m)
        );
      } else {
        setMessages(prev => prev.filter(m => String(m.id) !== tempId));
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      setMessages(prev => prev.filter(m => String(m.id) !== tempId));
    } finally {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }
  };

  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if (sendingRef.current) return;
    const trimmedText = messageText.trim();
    if ((!trimmedText && attachments.length === 0) || !activeChatUser) return;

    sendingRef.current = true;
    const targetUser = activeChatUser;
    const queuedAttachments = [...attachments];

    setMessageText('');
    setAttachments([]);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (socket && targetUser) {
      socket.emit('typing', { to: String(targetUser.id), isTyping: false });
    }

    const itemsToSend = queuedAttachments.length > 0 ? queuedAttachments : [null];
    try {
      for (let i = 0; i < itemsToSend.length; i++) {
        const item = itemsToSend[i];
        await sendSinglePayload(
          targetUser,
          i === 0 ? trimmedText : '',
          item ? item.file : null,
          item ? item.previewUrl : null,
          i
        );
      }
    } finally {
      sendingRef.current = false;
    }
  };

  const startVoiceRecording = async () => {
    if (!activeChatUser || isRecordingVoice) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      alert(_t('Voice recording is not supported in this browser.'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      voiceChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
      };

      recorder.start();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = setInterval(() => {
        setRecordingSeconds(s => s + 1);
      }, 1000);
    } catch {
      alert(_t('Microphone permission is required to record voice notes.'));
    }
  };

  const stopVoiceRecording = (shouldSend) => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    const targetUser = activeChatUser;
    setIsRecordingVoice(false);
    setRecordingSeconds(0);
    if (!recorder) return;

    const finish = () => {
      if (!shouldSend || !targetUser || voiceChunksRef.current.length === 0) {
        voiceChunksRef.current = [];
        return;
      }
      const rawMime = recorder.mimeType || 'audio/webm';
      const ext = rawMime.includes('ogg') ? 'ogg' : rawMime.includes('mp4') ? 'm4a' : 'webm';
      const blob = new Blob(voiceChunksRef.current, { type: rawMime });
      voiceChunksRef.current = [];
      if (blob.size < 200) return;
      const voiceFile = new File([blob], `voice_note_${Date.now()}.${ext}`, { type: rawMime });
      void sendSinglePayload(targetUser, '', voiceFile, null, 0);
    };

    if (recorder.state !== 'inactive') {
      const prevOnStop = recorder.onstop;
      recorder.onstop = (ev) => {
        if (prevOnStop) prevOnStop(ev);
        finish();
      };
      recorder.stop();
    } else {
      finish();
    }
    mediaRecorderRef.current = null;
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      addSelectedFiles(e.target.files);
      e.target.value = '';
    }
  };

  const isImageFile = (fileName) => {
    if (!fileName) return false;
    return /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName);
  };

  const isAudioFile = (fileName) => {
    if (!fileName) return false;
    return /\.(webm|ogg|mp3|m4a|wav|aac)$/i.test(fileName);
  };

  const formatContactTime = (dateString) => {
    if (!dateString) return '';
    const d = new Date(dateString);
    const now = new Date();
    const diffMs = now - d;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else if (diffDays === 1) {
      return 'Yesterday';
    } else if (diffDays < 7) {
      return d.toLocaleDateString([], { weekday: 'short' });
    } else {
      return d.toLocaleDateString([], { month: 'numeric', day: 'numeric', year: '2-digit' });
    }
  };

  const formatMessageDate = (dateString) => {
    const d = new Date(dateString);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return 'TODAY';
    if (d.toDateString() === yesterday.toDateString()) return 'YESTERDAY';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined }).toUpperCase();
  };

  const handleEmojiClick = (emoji) => {
    setMessageText(prev => prev + emoji);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleCopyContactInfo = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  // Filter contacts
  const filteredContacts = contacts.filter(u => {
    const fullName = `${u.first_name || ''} ${u.last_name || ''}`.toLowerCase();
    const email = (u.email || '').toLowerCase();
    const term = searchTerm.toLowerCase();
    const matchesSearch = fullName.includes(term) || email.includes(term);

    if (!matchesSearch) return false;
    if (activeFilter === 'unread') return (u.unread_count || 0) > 0;
    if (activeFilter === 'online') return !!u.isOnline;
    return true;
  }).sort((a, b) => {
    const dateA = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
    const dateB = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
    return dateB - dateA;
  });

  const filteredMessages = messages.filter(m => {
    if (!inChatSearchTerm.trim()) return true;
    return (m.message || '').toLowerCase().includes(inChatSearchTerm.toLowerCase()) ||
           (m.attachment_name || '').toLowerCase().includes(inChatSearchTerm.toLowerCase());
  });

  const unreadTotal = contacts.reduce((sum, c) => sum + (c.unread_count || 0), 0);

  return (
    <div className="flex-1 w-full h-full flex overflow-hidden bg-[#f0f2f5] select-none font-sans antialiased text-[#111b21]">

      {/* Hidden file inputs (multi-selection enabled) */}
      <input 
        type="file" 
        multiple
        ref={fileInputRef}
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      <input 
        type="file" 
        multiple
        accept="image/*,video/*"
        ref={photoInputRef}
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {/* ========================================================= */}
      {/* LEFT PANEL: WHATSAPP CHATS SIDEBAR (Width: 400px) */}
      {/* ========================================================= */}
      <div 
        className={`h-full bg-white border-r border-[#d1d7db] flex flex-col transition-all z-20 ${
          isMobile ? (activeChatUser ? 'hidden' : 'w-full') : 'w-[400px] min-w-[360px] max-w-[420px]'
        }`}
      >
        {/* Left Header Bar */}
        <div className="h-[60px] bg-[#f0f2f5] px-4 flex items-center justify-between border-b border-[#d1d7db] flex-shrink-0">
          {/* Current User Profile */}
          <div className="flex items-center gap-3">
            <div className="relative cursor-pointer" title={currentUser?.first_name ? `${currentUser.first_name} (You)` : _t("You")}>
              {currentUser?.profile_photo ? (
                <img 
                  src={currentUser.profile_photo.startsWith('http') ? currentUser.profile_photo : `${apiBaseUrl}/${currentUser.profile_photo}`}
                  alt="avatar"
                  className="w-10 h-10 rounded-full object-cover ring-1 ring-black/5"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#00a884] text-white flex items-center justify-center font-semibold text-sm shadow-xs">
                  {currentUser?.first_name?.charAt(0) || 'U'}{currentUser?.last_name?.charAt(0) || ''}
                </div>
              )}
              <span className="absolute bottom-0 right-0 w-3 h-3 bg-[#25d366] border-2 border-[#f0f2f5] rounded-full" />
            </div>
            <div className="flex flex-col">
              <span className="text-[14px] font-semibold text-[#111b21] leading-tight">
                {currentUser?.first_name || 'Enterprise'} {currentUser?.last_name || 'User'}
              </span>
              <span className="text-[11px] text-[#667781] leading-tight">
                {_t("SAR Connected")}
              </span>
            </div>
          </div>

          {/* Action Icons */}
          <div className="flex items-center gap-1 text-[#54656f]">
            <button 
              className="p-2 hover:bg-[#00000010] rounded-full transition-colors cursor-pointer"
              title={_t("Status")}
            >
              <CircleDashed size={20} />
            </button>
            <button 
              className="p-2 hover:bg-[#00000010] rounded-full transition-colors cursor-pointer"
              title={_t("New Chat")}
              onClick={() => {
                const el = document.getElementById('whatsapp-contact-search');
                if (el) el.focus();
              }}
            >
              <MessageSquarePlus size={20} />
            </button>
            <div className="relative">
              <button 
                onClick={() => setShowLeftMenu(!showLeftMenu)}
                className="p-2 hover:bg-[#00000010] rounded-full transition-colors cursor-pointer"
                title={_t("Menu")}
              >
                <MoreVertical size={20} />
              </button>
              {showLeftMenu && (
                <>
                  <div 
                    className="fixed inset-0 z-30" 
                    onClick={() => setShowLeftMenu(false)}
                  />
                  <div className="absolute right-0 top-11 bg-white shadow-xl rounded-md py-2 w-48 border border-neutral-100 z-40 text-sm text-[#111b21] animate-in fade-in duration-100">
                    <button 
                      onClick={() => { setActiveFilter('all'); setShowLeftMenu(false); }}
                      className="w-full text-left px-4 py-2 hover:bg-[#f5f6f6] flex items-center justify-between"
                    >
                      <span>{_t("All Chats")}</span>
                      <span className="text-xs text-neutral-400">{contacts.length}</span>
                    </button>
                    <button 
                      onClick={() => { setActiveFilter('unread'); setShowLeftMenu(false); }}
                      className="w-full text-left px-4 py-2 hover:bg-[#f5f6f6] flex items-center justify-between"
                    >
                      <span>{_t("Unread")}</span>
                      {unreadTotal > 0 && (
                        <span className="bg-[#25d366] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                          {unreadTotal}
                        </span>
                      )}
                    </button>
                    <button 
                      onClick={() => { setActiveFilter('online'); setShowLeftMenu(false); }}
                      className="w-full text-left px-4 py-2 hover:bg-[#f5f6f6] flex items-center justify-between"
                    >
                      <span>{_t("Online Team")}</span>
                      <span className="w-2 h-2 rounded-full bg-[#25d366]" />
                    </button>
                    <div className="h-px bg-neutral-100 my-1" />
                    <button 
                      onClick={() => { fetchContacts(); setShowLeftMenu(false); }}
                      className="w-full text-left px-4 py-2 hover:bg-[#f5f6f6]"
                    >
                      {_t("Refresh Contacts")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Search Bar & Filter Chips */}
        <div className="bg-white px-3 py-2 border-b border-[#e9edef] flex flex-col gap-2 flex-shrink-0">
          <div className="flex items-center gap-2 bg-[#f0f2f5] rounded-lg px-3 py-1.5 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#00a884] transition-all">
            <Search size={16} className="text-[#54656f] flex-shrink-0" />
            <input 
              id="whatsapp-contact-search"
              type="text"
              placeholder={_t("Search or start new chat")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-transparent text-[14px] text-[#111b21] placeholder-[#667781] outline-none w-full"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')}
                className="text-[#54656f] hover:text-[#111b21] p-0.5"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5 pb-1">
            <button
              onClick={() => setActiveFilter('all')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer flex-shrink-0 ${
                activeFilter === 'all' 
                  ? 'bg-[#e7fce3] text-[#008069]' 
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef]'
              }`}
            >
              {_t("All")}
            </button>
            <button
              onClick={() => setActiveFilter('unread')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
                activeFilter === 'unread' 
                  ? 'bg-[#e7fce3] text-[#008069]' 
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef]'
              }`}
            >
              <span>{_t("Unread")}</span>
              {unreadTotal > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                  activeFilter === 'unread' ? 'bg-[#008069] text-white' : 'bg-[#25d366] text-white'
                }`}>
                  {unreadTotal}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveFilter('online')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer flex-shrink-0 flex items-center gap-1.5 ${
                activeFilter === 'online' 
                  ? 'bg-[#e7fce3] text-[#008069]' 
                  : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#25d366]" />
              <span>{_t("Online")}</span>
            </button>
          </div>
        </div>

        {/* Contacts Scroll List */}
        <div className="flex-1 overflow-y-auto whatsapp-scroll divide-y-0">
          {loading ? (
            <div className="p-8 text-center text-[#667781] text-sm">
              <div className="inline-block animate-spin w-5 h-5 border-2 border-[#00a884] border-t-transparent rounded-full mb-3" />
              <div>{_t("Loading WhatsApp chats...")}</div>
            </div>
          ) : filteredContacts.length > 0 ? (
            filteredContacts.map(contact => {
              const isActive = activeChatUser?.id === contact.id;
              const hasUnread = (contact.unread_count || 0) > 0;
              
              return (
                <div 
                  key={contact.id}
                  onClick={() => {
                    setActiveChatUser(contact);
                    fetchHistory(contact.id);
                  }}
                  className={`h-[72px] px-3.5 flex items-center gap-3 cursor-pointer transition-colors relative group ${
                    isActive ? 'bg-[#f0f2f5]' : 'bg-white hover:bg-[#f5f6f6]'
                  }`}
                >
                  {/* Avatar with Online Badge */}
                  <div className="relative flex-shrink-0">
                    {contact.profile_photo ? (
                      <img 
                        src={contact.profile_photo.startsWith('http') ? contact.profile_photo : `${apiBaseUrl}/${contact.profile_photo}`}
                        alt=""
                        className="w-[49px] h-[49px] rounded-full object-cover"
                        onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                      />
                    ) : null}
                    <div 
                      className={`w-[49px] h-[49px] rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center font-medium text-[15px] ${
                        contact.profile_photo ? 'hidden' : 'flex'
                      }`}
                    >
                      {contact.first_name?.charAt(0)}{contact.last_name?.charAt(0)}
                    </div>
                    {contact.isOnline && (
                      <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-[#25d366] border-2 border-white rounded-full shadow-xs" title={_t("Online")} />
                    )}
                  </div>

                  {/* Contact Info & Last Message */}
                  <div className="flex-1 min-w-0 pr-1 flex flex-col justify-center h-full border-b border-[#e9edef] group-last:border-none">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[16px] font-normal text-[#111b21] truncate">
                        {contact.first_name} {contact.last_name}
                      </span>
                      <span className={`text-[12px] flex-shrink-0 font-normal ${hasUnread ? 'text-[#25d366] font-semibold' : 'text-[#667781]'}`}>
                        {formatContactTime(contact.last_message_time)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="text-[13.5px] text-[#667781] truncate flex items-center gap-1 pr-2">
                        {contact.id === activeChatUser?.id && partnerTyping ? (
                          <span className="text-[#25d366] font-medium flex items-center gap-1">
                            {_t("typing...")}
                          </span>
                        ) : (
                          <>
                            {contact.last_message ? (
                              <span className="truncate">{contact.last_message}</span>
                            ) : (
                              <span className="text-[#8696a0] italic truncate">
                                {contact.role === 'Superadmin' ? 'Platform Superadmin' : (contact.tenant_name || 'Team member')}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {hasUnread && (
                        <span className="bg-[#25d366] text-white text-[11px] font-bold min-w-[20px] h-[20px] rounded-full px-1.5 flex items-center justify-center shadow-xs flex-shrink-0">
                          {contact.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-[#667781] text-sm">
              <Users size={36} className="mx-auto text-neutral-300 mb-2" />
              <div>{_t("No conversations match your filter.")}</div>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* RIGHT CANVAS: WHATSAPP CHAT / EMPTY STATE */}
      {/* ========================================================= */}
      <div 
        className={`flex-1 h-full flex flex-col overflow-hidden relative ${
          isMobile ? (!activeChatUser ? 'hidden' : 'w-full') : 'flex'
        }`}
      >
        {activeChatUser ? (
          <>
            {/* WhatsApp Active Header */}
            <div className="h-[60px] bg-[#f0f2f5] px-4 flex items-center justify-between border-b border-[#d1d7db] flex-shrink-0 z-10">
              <div className="flex items-center gap-3 min-w-0">
                {isMobile && (
                  <button 
                    onClick={() => setActiveChatUser(null)}
                    className="p-1 -ml-1 text-[#54656f] hover:text-[#111b21] cursor-pointer"
                  >
                    <ChevronLeft size={24} />
                  </button>
                )}

                <div 
                  className="flex items-center gap-3 cursor-pointer select-none"
                  onClick={() => setShowInfoDrawer(!showInfoDrawer)}
                >
                  <div className="relative flex-shrink-0">
                    {activeChatUser.profile_photo ? (
                      <img 
                        src={activeChatUser.profile_photo.startsWith('http') ? activeChatUser.profile_photo : `${apiBaseUrl}/${activeChatUser.profile_photo}`}
                        alt=""
                        className="w-10 h-10 rounded-full object-cover"
                        onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                      />
                    ) : null}
                    <div 
                      className={`w-10 h-10 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center font-medium text-sm ${
                        activeChatUser.profile_photo ? 'hidden' : 'flex'
                      }`}
                    >
                      {activeChatUser.first_name?.charAt(0)}{activeChatUser.last_name?.charAt(0)}
                    </div>
                    {activeChatUser.isOnline && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 bg-[#25d366] border-2 border-white rounded-full shadow-xs" />
                    )}
                  </div>

                  <div className="flex flex-col min-w-0">
                    <span className="text-[16px] font-medium text-[#111b21] truncate leading-tight">
                      {activeChatUser.first_name} {activeChatUser.last_name}
                    </span>
                    <span className="text-[12px] truncate leading-tight">
                      {partnerTyping ? (
                        <span className="text-[#25d366] font-semibold animate-pulse">{_t("typing...")}</span>
                      ) : activeChatUser.isOnline ? (
                        <span className="text-[#25d366] font-medium">{_t("online")}</span>
                      ) : (
                        <span className="text-[#667781]">
                          {activeChatUser.role} • {activeChatUser.tenant_name || 'Enterprise'}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1 text-[#54656f]">
                <button 
                  onClick={() => handleCallInitiate(false)}
                  className="p-2 hover:bg-[#00000010] rounded-full transition-colors cursor-pointer"
                  title={_t("Voice Call")}
                >
                  <Phone size={19} />
                </button>
                <button 
                  onClick={() => handleCallInitiate(true)}
                  className="p-2 hover:bg-[#00000010] rounded-full transition-colors cursor-pointer"
                  title={_t("Video Call")}
                >
                  <VideoIcon size={20} />
                </button>
                <div className="h-5 w-px bg-neutral-300 mx-1" />
                <button 
                  onClick={() => setInChatSearchOpen(!inChatSearchOpen)}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    inChatSearchOpen ? 'bg-[#00000015] text-[#111b21]' : 'hover:bg-[#00000010]'
                  }`}
                  title={_t("Search in conversation")}
                >
                  <Search size={19} />
                </button>
                <button 
                  onClick={() => setShowInfoDrawer(!showInfoDrawer)}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showInfoDrawer ? 'bg-[#00000015] text-[#111b21]' : 'hover:bg-[#00000010]'
                  }`}
                  title={_t("Contact info")}
                >
                  <MoreVertical size={20} />
                </button>
              </div>
            </div>

            {/* In-Chat Search Bar (Collapsible) */}
            {inChatSearchOpen && (
              <div className="bg-[#f0f2f5] px-4 py-2 border-b border-[#d1d7db] flex items-center gap-2 animate-in slide-in-from-top-2 duration-150 z-10">
                <Search size={16} className="text-[#54656f]" />
                <input 
                  type="text"
                  placeholder={_t("Search in conversation...")}
                  value={inChatSearchTerm}
                  onChange={(e) => setInChatSearchTerm(e.target.value)}
                  autoFocus
                  className="flex-1 bg-white rounded-md px-3 py-1.5 text-sm outline-none border border-neutral-300 focus:border-[#00a884]"
                />
                <button 
                  onClick={() => { setInChatSearchOpen(false); setInChatSearchTerm(''); }}
                  className="text-[#54656f] hover:text-[#111b21] p-1"
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {/* Conversation Canvas & Messages Area with WhatsApp Doodle Wallpaper */}
            <div 
              className="flex-1 overflow-y-auto px-4 sm:px-8 md:px-12 lg:px-16 py-4 flex flex-col relative whatsapp-scroll"
              style={{
                backgroundColor: '#efeae2',
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='%23000000' fill-opacity='0.04' fill-rule='evenodd'%3E%3Cpath d='M11 18c3.866 0 7-3.134 7-7s-3.134-7-7-7-7 3.134-7 7 3.134 7 7 7zm48 25c3.866 0 7-3.134 7-7s-3.134-7-7-7-7 3.134-7 7 3.134 7 7 7zm-43-7c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3zm63 31c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3zM34 90c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3zm56-76c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3zM12 86c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm28-65c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm23-11c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm-6 60c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm29 22c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zM32 63c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm57-13c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm-9-21c1.105 0 2-.895 2-2s-.895-2-2-2-2 .895-2 2 .895 2 2 2zM60 91c1.105 0 2-.895 2-2s-.895-2-2-2-2 .895-2 2 .895 2 2 2zM35 41c1.105 0 2-.895 2-2s-.895-2-2-2-2 .895-2 2 .895 2 2 2zM12 60c1.105 0 2-.895 2-2s-.895-2-2-2-2 .895-2 2 .895 2 2 2z' /%3E%3C/g%3E%3C/svg%3E")`
              }}
            >
              {/* Centered WhatsApp Conversation Stream with Balanced Left & Right Margins */}
              <div className="w-full max-w-4xl mx-auto flex flex-col gap-2.5">
                {/* WhatsApp Yellow Encryption Notice */}
                <div className="mx-auto my-2 max-w-md bg-[#ffeecd] rounded-lg px-3.5 py-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,.13)] text-[#54656f] text-[12.5px] text-center flex items-center justify-center gap-2">
                  <Lock size={13} className="text-[#54656f] flex-shrink-0" />
                  <span>{_t("Messages are end-to-end encrypted within your enterprise organization.")}</span>
                </div>

                {/* Messages Mapping */}
                {filteredMessages.map((msg, idx) => {
                  const isMe = String(msg.sender_id) === String(currentUser?.id);
                  const hasAttachment = !!msg.attachment_path;
                  const isImage = isImageFile(msg.attachment_name);
                  const prevMsg = filteredMessages[idx - 1];
                  const showDatePill = !prevMsg || (new Date(msg.created_at).toDateString() !== new Date(prevMsg.created_at).toDateString());

                  return (
                    <React.Fragment key={msg.id}>
                      {/* Date Pill */}
                      {showDatePill && (
                        <div className="mx-auto my-2 bg-white/90 text-[#54656f] text-[12px] font-medium px-3 py-1 rounded-lg shadow-[0_1px_0.5px_rgba(11,20,26,.13)]">
                          {formatMessageDate(msg.created_at)}
                        </div>
                      )}

                      {/* Message Bubble Container */}
                      <div 
                        className={`flex w-full ${isMe ? 'justify-end' : 'justify-start'}`}
                      >
                        <div 
                          className={`relative max-w-[85%] sm:max-w-[70%] md:max-w-[580px] rounded-lg text-[14.2px] leading-[19px] shadow-[0_1px_0.5px_rgba(11,20,26,.13)] ${
                            isMe 
                              ? 'bg-[#d9fdd3] text-[#111b21] rounded-tr-none' 
                              : 'bg-white text-[#111b21] rounded-tl-none'
                          } ${hasAttachment && isImage ? 'p-1' : 'px-3 py-2'}`}
                        >
                          {/* Outgoing WhatsApp Tail */}
                          {isMe && (
                            <svg 
                              className="absolute -top-0 -right-2 text-[#d9fdd3]" 
                              width="8" 
                              height="13" 
                              viewBox="0 0 8 13"
                            >
                              <path opacity="0.13" fill="currentColor" d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z"/>
                              <path fill="currentColor" d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z"/>
                            </svg>
                          )}

                          {/* Incoming WhatsApp Tail */}
                          {!isMe && (
                            <svg 
                              className="absolute -top-0 -left-2 text-white" 
                              width="8" 
                              height="13" 
                              viewBox="0 0 8 13"
                            >
                              <path opacity="0.13" fill="currentColor" d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z"/>
                              <path fill="currentColor" d="M1.533 2.568L8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"/>
                            </svg>
                          )}

                          {/* Attachment Body */}
                          {hasAttachment && (
                            <div className={msg.message ? 'mb-1.5' : 'mb-0'}>
                              {msg.attachment_path === 'uploading...' ? (
                                <div className="p-4 text-center text-neutral-500 text-xs">
                                  {_t("Uploading")} {msg.attachment_name}...
                                </div>
                              ) : isImage ? (
                                <a 
                                  href={`${apiBaseUrl}/${msg.attachment_path}`} 
                                  target="_blank" 
                                  rel="noreferrer"
                                  className="block overflow-hidden rounded-md cursor-pointer"
                                >
                                  <img 
                                    src={`${apiBaseUrl}/${msg.attachment_path}`} 
                                    alt="attachment" 
                                    className="max-w-full max-h-[320px] object-cover rounded-md hover:opacity-95 transition"
                                  />
                                </a>
                              ) : isAudioFile(msg.attachment_name) ? (
                                <div className="min-w-[230px] pt-1">
                                  <audio
                                    controls
                                    preload="metadata"
                                    src={`${apiBaseUrl}/${msg.attachment_path}`}
                                    className="w-full h-9"
                                  />
                                </div>
                              ) : (
                                <a 
                                  href={`${apiBaseUrl}/${msg.attachment_path}`} 
                                  target="_blank" 
                                  rel="noreferrer"
                                  className={`flex items-center gap-3 p-3 rounded-md transition ${
                                    isMe ? 'bg-[#c3e8be] hover:bg-[#b5deb0]' : 'bg-[#f0f2f5] hover:bg-[#e9edef]'
                                  }`}
                                >
                                  <div className="w-10 h-10 rounded-md bg-[#00a884] text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                                    <FileText size={20} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-[13px] font-medium text-[#111b21] truncate">
                                      {msg.attachment_name}
                                    </div>
                                    <div className="text-[11px] text-[#667781] uppercase font-semibold flex items-center gap-1">
                                      <span>{_t("Document")}</span>
                                    </div>
                                  </div>
                                  <Download size={16} className="text-[#667781] hover:text-[#111b21] flex-shrink-0" />
                                </a>
                              )}
                            </div>
                          )}

                          {/* Text Message */}
                          {msg.message && (
                            <div className="whitespace-pre-wrap break-words pr-16 select-text">
                              {msg.message}
                            </div>
                          )}

                          {/* Time & Double Check status */}
                          <div className="flex items-center justify-end gap-1 float-right mt-1 ml-3 text-[11px] text-[#667781] select-none">
                            <span>
                              {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {isMe && (
                              <span>
                                {msg.is_read ? (
                                  <CheckCheck size={14} className="text-[#53bdeb]" />
                                ) : (
                                  <CheckCheck size={14} className="text-[#8696a0]" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* WhatsApp-style Multi-Image & Attachment Preview Strip */}
            {attachments.length > 0 && (
              <div className="bg-[#f0f2f5] px-4 sm:px-8 md:px-12 lg:px-16 py-2.5 border-t border-[#d1d7db] z-10 animate-in slide-in-from-bottom-2">
                <div className="w-full max-w-4xl mx-auto flex items-center gap-2.5 overflow-x-auto whatsapp-scroll pb-1">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="relative flex-shrink-0 group rounded-xl border border-neutral-300 bg-white shadow-xs overflow-hidden"
                    >
                      {att.isImage && att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.file.name}
                          className="w-20 h-20 object-cover block"
                        />
                      ) : (
                        <div className="w-36 h-20 p-2.5 flex flex-col justify-between bg-white">
                          <div className="w-7 h-7 rounded bg-[#00a884] text-white flex items-center justify-center">
                            <FileText size={15} />
                          </div>
                          <span className="text-[11px] font-medium text-[#111b21] truncate">
                            {att.file.name}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 hover:bg-black text-white flex items-center justify-center shadow cursor-pointer"
                        title={_t('Remove')}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="w-20 h-20 flex-shrink-0 rounded-xl border-2 border-dashed border-neutral-300 hover:border-[#00a884] bg-white/80 hover:bg-white text-neutral-500 hover:text-[#008069] flex flex-col items-center justify-center gap-1 transition cursor-pointer"
                    title={_t('Add more photos')}
                  >
                    <Plus size={18} />
                    <span className="text-[10px] font-semibold">{_t('Add')}</span>
                  </button>
                  {attachments.length > 1 && (
                    <button
                      type="button"
                      onClick={clearAttachments}
                      className="text-[11px] font-semibold text-red-600 hover:underline px-2 flex-shrink-0 cursor-pointer"
                    >
                      {_t('Clear all')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* WhatsApp Bottom Input Bar */}
            <div className="min-h-[62px] bg-[#f0f2f5] px-4 sm:px-8 md:px-12 lg:px-16 py-2.5 flex items-center justify-center border-t border-[#d1d7db] flex-shrink-0 z-10">
              <div className="w-full max-w-4xl mx-auto flex items-center gap-2.5 relative">
                {/* Emoji Quick Picker Panel */}
                {showEmojiPicker && (
                  <div className="absolute bottom-[54px] left-0 bg-white rounded-xl shadow-2xl border border-neutral-200 p-3 w-80 z-30 animate-in fade-in zoom-in-95 duration-100">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-neutral-100">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">{_t("Quick Emojis")}</span>
                      <button 
                        onClick={() => setShowEmojiPicker(false)}
                        className="text-neutral-400 hover:text-neutral-700"
                      >
                        <X size={15} />
                      </button>
                    </div>
                    <div className="grid grid-cols-8 gap-1.5 max-h-48 overflow-y-auto whatsapp-scroll text-xl">
                      {QUICK_EMOJIS.map((emoji, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleEmojiClick(emoji)}
                          className="hover:scale-125 transition-transform p-1 rounded hover:bg-neutral-100 flex items-center justify-center"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Attachment Dropdown Menu */}
                {showAttachMenu && (
                  <div className="absolute bottom-[54px] left-10 bg-white rounded-xl shadow-2xl border border-neutral-200 py-2 w-48 z-30 animate-in fade-in zoom-in-95 duration-100">
                    <button 
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="w-full px-4 py-2.5 text-left text-sm text-[#111b21] hover:bg-[#f5f6f6] flex items-center gap-3"
                    >
                      <div className="w-7 h-7 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center">
                        <ImageIcon size={15} />
                      </div>
                      <span>{_t("Photos & Videos")}</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full px-4 py-2.5 text-left text-sm text-[#111b21] hover:bg-[#f5f6f6] flex items-center gap-3"
                    >
                      <div className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center">
                        <FileText size={15} />
                      </div>
                      <span>{_t("Document")}</span>
                    </button>
                  </div>
                )}

                {/* Smile Emoji Button */}
                <button 
                  type="button"
                  onClick={() => {
                    setShowEmojiPicker(!showEmojiPicker);
                    setShowAttachMenu(false);
                  }}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showEmojiPicker ? 'text-[#00a884] bg-neutral-200' : 'text-[#54656f] hover:text-[#111b21] hover:bg-[#00000010]'
                  }`}
                  title={_t("Emojis")}
                >
                  <Smile size={22} />
                </button>

                {/* Attachment Paperclip Button */}
                <button 
                  type="button"
                  onClick={() => {
                    setShowAttachMenu(!showAttachMenu);
                    setShowEmojiPicker(false);
                  }}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showAttachMenu ? 'text-[#00a884] bg-neutral-200' : 'text-[#54656f] hover:text-[#111b21] hover:bg-[#00000010]'
                  }`}
                  title={_t("Attach file")}
                >
                  <Paperclip size={22} />
                </button>

                {/* Input Form with Rounded Box (or active Voice Recording Bar) */}
                {isRecordingVoice ? (
                  <div className="flex-1 flex items-center justify-between bg-white rounded-lg px-4 py-2 shadow-xs border border-red-200">
                    <div className="flex items-center gap-2.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                      <span className="text-sm font-semibold text-neutral-800">
                        {_t('Recording voice note')}... {Math.floor(recordingSeconds / 60)}:{String(recordingSeconds % 60).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                      >
                        {_t('Cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(true)}
                        className="px-3.5 py-1.5 rounded-full bg-[#00a884] hover:bg-[#008f6f] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <Send size={13} />
                        <span>{_t('Send')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                <form 
                  onSubmit={handleSendMessage}
                  className="flex-1 flex items-center gap-2"
                >
                  <textarea 
                    ref={textareaRef}
                    id="chat-textarea"
                    rows={1}
                    placeholder={attachments.length > 0 ? "Add a caption..." : "Type a message"}
                    value={messageText}
                    onChange={handleTextareaChange}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.repeat) {
                        e.preventDefault();
                        handleSendMessage(e);
                      }
                    }}
                    onPaste={(e) => {
                      if (e.clipboardData.files && e.clipboardData.files.length > 0) {
                        addSelectedFiles(e.clipboardData.files);
                      }
                    }}
                    className="flex-1 bg-white rounded-lg px-4 py-2.5 text-[15px] text-[#111b21] placeholder-[#667781] outline-none shadow-xs border border-transparent focus:border-neutral-300 resize-none max-h-32 whatsapp-scroll font-normal"
                  />

                  {/* Send Button or Mic Button */}
                  {messageText.trim() || attachments.length > 0 ? (
                    <button 
                      type="submit"
                      className="w-10 h-10 rounded-full bg-[#00a884] hover:bg-[#008f6f] text-white flex items-center justify-center flex-shrink-0 shadow-md transition active:scale-95 cursor-pointer"
                      title={_t("Send")}
                    >
                      <Send size={18} className="-ml-0.5" />
                    </button>
                  ) : (
                    <button 
                      type="button"
                      className="w-10 h-10 rounded-full text-[#54656f] hover:text-[#111b21] hover:bg-[#00000010] flex items-center justify-center flex-shrink-0 transition cursor-pointer"
                      title={_t("Record voice message")}
                      onClick={startVoiceRecording}
                    >
                      <Mic size={22} />
                    </button>
                  )}
                </form>
                )}
              </div>
            </div>
          </>
        ) : (
          /* ========================================================= */
          /* EMPTY STATE: AUTHENTIC WHATSAPP WEB DESKTOP SCREEN */
          /* ========================================================= */
          <div className="flex-1 h-full bg-[#f0f2f5] flex flex-col items-center justify-center p-8 select-none relative border-b-6 border-[#25d366]">
            <div className="max-w-[500px] text-center flex flex-col items-center -mt-8">
              
              {/* WhatsApp Web Laptop & Device Vector Artwork */}
              <div className="relative w-64 h-48 mb-8 flex items-center justify-center">
                {/* Outer Glow */}
                <div className="absolute inset-0 bg-[#25d366]/10 rounded-full blur-2xl" />

                {/* Monitor Frame */}
                <div className="relative w-56 h-36 bg-white rounded-xl shadow-lg border border-neutral-200 flex flex-col overflow-hidden">
                  <div className="h-4 bg-[#f0f2f5] border-b border-neutral-200 flex items-center px-2 gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  </div>
                  <div className="flex-1 flex p-2 gap-2 bg-[#efeae2]/50">
                    <div className="w-12 bg-neutral-200/60 rounded-sm" />
                    <div className="flex-1 flex flex-col gap-1.5 justify-center">
                      <div className="h-2 w-3/4 bg-white rounded shadow-xs" />
                      <div className="h-2 w-1/2 bg-[#d9fdd3] self-end rounded shadow-xs" />
                      <div className="h-2 w-2/3 bg-white rounded shadow-xs" />
                    </div>
                  </div>
                </div>

                {/* Phone Frame overlay */}
                <div className="absolute -bottom-2 right-4 w-16 h-28 bg-neutral-900 rounded-xl shadow-2xl p-1 border-2 border-white flex flex-col">
                  <div className="w-4 h-1 bg-neutral-700 mx-auto rounded-full mb-1" />
                  <div className="flex-1 bg-[#efeae2] rounded-md p-1 flex flex-col justify-end gap-1">
                    <div className="h-1.5 w-full bg-white rounded" />
                    <div className="h-1.5 w-3/4 bg-[#25d366] self-end rounded" />
                  </div>
                </div>

                {/* WhatsApp Circular Badge */}
                <div className="absolute -top-2 left-6 w-11 h-11 bg-[#25d366] text-white rounded-full flex items-center justify-center shadow-lg ring-4 ring-white animate-bounce duration-1000">
                  <svg className="w-6 h-6 fill-current" viewBox="0 0 24 24">
                    <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.311.045-.698.059-1.146-.086-.27-.086-.621-.214-1.074-.413-1.888-.829-3.118-2.766-3.212-2.893-.095-.127-.772-1.029-.772-1.962 0-.933.489-1.393.663-1.583.174-.191.38-.239.506-.239.13 0 .26.002.373.007.12.006.279-.045.437.334.162.388.552 1.346.601 1.444.049.098.082.213.017.342-.066.13-.098.21-.195.325-.098.115-.205.257-.293.345-.098.098-.201.205-.086.402.114.197.508.837 1.09 1.355.751.669 1.385.876 1.582.974.197.098.312.082.427-.049.115-.131.492-.574.623-.771.13-.197.261-.164.44-.098.179.066 1.135.535 1.33.633.195.098.326.147.374.229.048.082.048.475-.096.88z"/>
                  </svg>
                </div>
              </div>

              <h2 className="text-[32px] font-light text-[#41525d] mb-3">
                {_t("SAR WhatsApp Web")}
              </h2>
              
              <p className="text-[14px] text-[#667781] leading-relaxed mb-6 max-w-[420px]">
                {_t("Send and receive real-time messages, share documents, and collaborate securely across your organization.")}
              </p>

              <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-full border border-neutral-200 text-xs text-[#54656f] shadow-xs">
                <ShieldCheck size={16} className="text-[#00a884]" />
                <span>{_t("Enterprise grade encryption active")}</span>
              </div>
            </div>

            {/* Bottom Lock Notice */}
            <div className="absolute bottom-6 flex items-center gap-1.5 text-xs text-[#8696a0]">
              <Lock size={12} />
              <span>{_t("End-to-end encrypted within your enterprise organization")}</span>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* CONTACT INFO SLIDE-OUT DRAWER (WHATSAPP WEB STYLE) */}
        {/* ========================================================= */}
        {showInfoDrawer && activeChatUser && (
          <div className="absolute top-0 right-0 bottom-0 w-full max-w-[400px] bg-[#f0f2f5] border-l border-[#d1d7db] shadow-2xl z-30 flex flex-col animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="h-[60px] bg-[#f0f2f5] px-5 flex items-center gap-6 border-b border-[#d1d7db] flex-shrink-0">
              <button 
                onClick={() => setShowInfoDrawer(false)}
                className="text-[#54656f] hover:text-[#111b21] cursor-pointer"
              >
                <X size={20} />
              </button>
              <span className="text-[16px] font-medium text-[#111b21]">
                {_t("Contact info")}
              </span>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto whatsapp-scroll divide-y-8 divide-[#f0f2f5]">
              {/* Profile Card */}
              <div className="bg-white p-6 flex flex-col items-center">
                {activeChatUser.profile_photo ? (
                  <img 
                    src={activeChatUser.profile_photo.startsWith('http') ? activeChatUser.profile_photo : `${apiBaseUrl}/${activeChatUser.profile_photo}`}
                    alt=""
                    className="w-44 h-44 rounded-full object-cover shadow-md mb-4 border-2 border-neutral-100"
                  />
                ) : (
                  <div className="w-44 h-44 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center font-bold text-5xl shadow-md mb-4 border-2 border-neutral-100">
                    {activeChatUser.first_name?.charAt(0)}{activeChatUser.last_name?.charAt(0)}
                  </div>
                )}
                
                <h3 className="text-[20px] font-semibold text-[#111b21] mb-1 text-center">
                  {activeChatUser.first_name} {activeChatUser.last_name}
                </h3>
                
                <p className="text-[14px] text-[#667781] mb-5 text-center">
                  {activeChatUser.email}
                </p>

                {/* Call Action Pills */}
                <div className="flex items-center gap-4">
                  <button 
                    onClick={() => handleCallInitiate(false)}
                    className="flex flex-col items-center gap-1.5 text-[#008069] hover:opacity-80 transition cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-full border border-neutral-200 bg-[#f0f2f5] flex items-center justify-center">
                      <Phone size={18} />
                    </div>
                    <span className="text-xs font-medium">{_t("Audio")}</span>
                  </button>

                  <button 
                    onClick={() => handleCallInitiate(true)}
                    className="flex flex-col items-center gap-1.5 text-[#008069] hover:opacity-80 transition cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-full border border-neutral-200 bg-[#f0f2f5] flex items-center justify-center">
                      <VideoIcon size={18} />
                    </div>
                    <span className="text-xs font-medium">{_t("Video")}</span>
                  </button>

                  <button 
                    onClick={() => handleCopyContactInfo(activeChatUser.email)}
                    className="flex flex-col items-center gap-1.5 text-[#008069] hover:opacity-80 transition cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-full border border-neutral-200 bg-[#f0f2f5] flex items-center justify-center">
                      {copiedText ? <Check size={18} className="text-[#00a884]" /> : <Copy size={18} />}
                    </div>
                    <span className="text-xs font-medium">{copiedText ? _t("Copied") : _t("Copy")}</span>
                  </button>
                </div>
              </div>

              {/* About & Role Card */}
              <div className="bg-white p-5">
                <div className="text-[13px] text-[#008069] font-medium mb-1.5">
                  {_t("About & Designation")}
                </div>
                <div className="text-[15px] text-[#111b21] font-medium mb-1">
                  {activeChatUser.role}
                </div>
                <div className="text-[13px] text-[#667781]">
                  {activeChatUser.role === 'Superadmin' ? _t("System Platform Superadmin") : (activeChatUser.tenant_name || 'Organization Workspace')}
                </div>
              </div>

              {/* Contact Details Card */}
              <div className="bg-white p-5 space-y-4">
                <div className="text-[13px] text-[#008069] font-medium">
                  {_t("Contact Details")}
                </div>
                <div>
                  <div className="text-xs text-[#667781] mb-0.5">{_t("Email Address")}</div>
                  <div className="text-sm font-medium text-[#111b21] select-text">{activeChatUser.email}</div>
                </div>
                <div>
                  <div className="text-xs text-[#667781] mb-0.5">{_t("Phone Number")}</div>
                  <div className="text-sm font-medium text-[#111b21] select-text">{activeChatUser.contact || activeChatUser.phone || 'Not specified'}</div>
                </div>
                <div>
                  <div className="text-xs text-[#667781] mb-0.5">{_t("Organization Tenant")}</div>
                  <div className="text-sm font-medium text-[#111b21]">{activeChatUser.tenant_name || 'System Platform'}</div>
                </div>
              </div>

              {/* Encryption & Security Card */}
              <div className="bg-white p-5">
                <div className="flex items-start gap-3">
                  <Lock size={18} className="text-[#54656f] mt-0.5" />
                  <div>
                    <div className="text-sm font-medium text-[#111b21] mb-0.5">{_t("Encryption")}</div>
                    <div className="text-xs text-[#667781] leading-relaxed">
                      {_t("Messages and calls are end-to-end encrypted. Nobody outside of this chat can read or listen to them.")}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

    </div>
  );
};

export default GlobalChatPage;
