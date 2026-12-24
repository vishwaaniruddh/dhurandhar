import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import { AppState, Vibration } from 'react-native';
import { io, Socket } from 'socket.io-client';
import { apiFetch, getDefaultSocketUrl } from '../api/client';
import { getStorageItem } from '../utils/storage';
import {
  syncPushTokenWithServer,
  subscribePushTokenRefresh,
  showLocalSystemNotification,
} from '../utils/pushNotifications';
import { useAuth } from './AuthContext';

export interface ChatContact {
  id: number | string;
  first_name?: string;
  last_name?: string;
  role?: string;
  email?: string;
  profile_photo?: string | null;
  last_message_time?: string | null;
  last_message?: string | null;
  unread_count?: number;
}

export interface ChatMessageItem {
  id: number | string;
  sender_id: number | string;
  receiver_id: number | string;
  message: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
  is_read?: number | boolean;
  created_at: string;
}

export type CallState = 'idle' | 'dialing' | 'ringing' | 'connected';

export interface ChatCallData {
  peerId: string;
  peerName: string;
  callerName: string;
  isVideo: boolean;
  isIncoming: boolean;
  offer?: any;
  error?: string;
}

export interface IncomingMessageToast {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
}

type WebRtcSignalListener = (event: {
  type: 'answer-made' | 'ice-candidate' | 'call-rejected' | 'call-ended' | 'call-failed';
  payload: any;
}) => void;

interface ChatContextValue {
  socket: Socket | null;
  socketConnected: boolean;
  contacts: ChatContact[];
  contactsLoading: boolean;
  totalUnreadCount: number;
  onlineUserIds: Set<string>;
  incomingToast: IncomingMessageToast | null;
  dismissIncomingToast: () => void;
  refreshContacts: (silent?: boolean) => Promise<void>;
  setContacts: React.Dispatch<React.SetStateAction<ChatContact[]>>;
  setActivePartnerId: (partnerId: string | null) => void;
  markContactReadLocal: (partnerId: number | string) => void;
  emitTyping: (toUserId: number | string, isTyping: boolean) => void;
  callState: CallState;
  callData: ChatCallData | null;
  initiateCall: (partner: ChatContact, isVideo: boolean) => Promise<void>;
  acceptCall: () => void;
  rejectCall: () => void;
  endCall: () => void;
  setCallConnected: () => void;
  emitCallOffer: (toUserId: string, offer: any, isVideo: boolean, callerName: string) => void;
  emitCallAnswer: (toUserId: string, answer: any) => void;
  emitIceCandidate: (toUserId: string, candidate: any) => void;
  subscribeCallSignals: (listener: WebRtcSignalListener) => () => void;
}

const ChatContext = createContext<ChatContextValue>({
  socket: null,
  socketConnected: false,
  contacts: [],
  contactsLoading: false,
  totalUnreadCount: 0,
  onlineUserIds: new Set(),
  incomingToast: null,
  dismissIncomingToast: () => {},
  refreshContacts: async () => {},
  setContacts: () => {},
  setActivePartnerId: () => {},
  markContactReadLocal: () => {},
  emitTyping: () => {},
  callState: 'idle',
  callData: null,
  initiateCall: async () => {},
  acceptCall: () => {},
  rejectCall: () => {},
  endCall: () => {},
  setCallConnected: () => {},
  emitCallOffer: () => {},
  emitCallAnswer: () => {},
  emitIceCandidate: () => {},
  subscribeCallSignals: () => () => {},
});

export const useChat = () => useContext(ChatContext);

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [incomingToast, setIncomingToast] = useState<IncomingMessageToast | null>(null);

  const [callState, setCallState] = useState<CallState>('idle');
  const [callData, setCallData] = useState<ChatCallData | null>(null);

  const activePartnerIdRef = useRef<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const contactsRef = useRef<ChatContact[]>([]);
  const callStateRef = useRef<CallState>('idle');
  const callDataRef = useRef<ChatCallData | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signalListenersRef = useRef<Set<WebRtcSignalListener>>(new Set());

  useEffect(() => {
    currentUserIdRef.current = user?.id != null ? String(user.id) : null;
  }, [user?.id]);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    callDataRef.current = callData;
  }, [callData]);

  const setActivePartnerId = useCallback((partnerId: string | null) => {
    activePartnerIdRef.current = partnerId;
  }, []);

  const dismissIncomingToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setIncomingToast(null);
  }, []);

  const refreshContacts = useCallback(
    async (silent = true) => {
      if (!user) {
        setContacts([]);
        return;
      }
      if (!silent) setContactsLoading(true);
      try {
        const res = await apiFetch('/chat?action=contacts');
        if (res?.success && Array.isArray(res.data)) {
          setContacts(res.data);
        }
      } catch {
        // ignore transient offline error
      } finally {
        if (!silent) setContactsLoading(false);
      }
    },
    [user]
  );

  const markContactReadLocal = useCallback((partnerId: number | string) => {
    const target = String(partnerId);
    setContacts((prev) =>
      prev.map((c) => (String(c.id) === target ? { ...c, unread_count: 0 } : c))
    );
  }, []);

  const emitTyping = useCallback((toUserId: number | string, isTyping: boolean) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('typing', { to: String(toUserId), isTyping });
    }
  }, []);

  const subscribeCallSignals = useCallback((listener: WebRtcSignalListener) => {
    signalListenersRef.current.add(listener);
    return () => {
      signalListenersRef.current.delete(listener);
    };
  }, []);

  const initiateCall = useCallback(
    async (partner: ChatContact, isVideo: boolean) => {
      if (!partner?.id) return;
      const peerName =
        `${partner.first_name || ''} ${partner.last_name || ''}`.trim() ||
        partner.email ||
        `User #${partner.id}`;
      const callerName = user
        ? `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email || 'Someone'
        : 'Someone';

      setCallData({
        peerId: String(partner.id),
        peerName,
        callerName,
        isVideo,
        isIncoming: false,
      });
      setCallState('dialing');

      try {
        const fd = new FormData();
        fd.append('receiver_id', String(partner.id));
        fd.append('message', isVideo ? '📹 Video call initiated' : '📞 Voice call initiated');
        await apiFetch('/chat?action=message', {
          method: 'POST',
          body: fd,
        });
      } catch {
        // non-fatal
      }
    },
    [user]
  );

  const acceptCall = useCallback(() => {
    Vibration.cancel();
    setCallState('connected');
  }, []);

  const rejectCall = useCallback(() => {
    Vibration.cancel();
    const cur = callDataRef.current;
    if (cur?.peerId && socketRef.current?.connected) {
      socketRef.current.emit('reject-call', { to: cur.peerId });
    }
    setCallState('idle');
    setCallData(null);
  }, []);

  const endCall = useCallback(() => {
    Vibration.cancel();
    const cur = callDataRef.current;
    if (cur?.peerId && socketRef.current?.connected) {
      socketRef.current.emit('end-call', { to: cur.peerId });
    }
    setCallState('idle');
    setCallData(null);
  }, []);

  const setCallConnected = useCallback(() => {
    setCallState('connected');
  }, []);

  const emitCallOffer = useCallback(
    (toUserId: string, offer: any, isVideo: boolean, callerName: string) => {
      socketRef.current?.emit('call-user', {
        userToCall: String(toUserId),
        offer,
        isVideo,
        callerName,
      });
    },
    []
  );

  const emitCallAnswer = useCallback((toUserId: string, answer: any) => {
    socketRef.current?.emit('make-answer', {
      to: String(toUserId),
      answer,
    });
  }, []);

  const emitIceCandidate = useCallback((toUserId: string, candidate: any) => {
    socketRef.current?.emit('ice-candidate', {
      to: String(toUserId),
      candidate,
    });
  }, []);

  useEffect(() => {
    if (authLoading || !user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocket(null);
      setSocketConnected(false);
      setContacts([]);
      setOnlineUserIds(new Set());
      setCallState('idle');
      setCallData(null);
      return;
    }

    let cancelled = false;
    void refreshContacts(false);
    void syncPushTokenWithServer();
    const unsubTokenRefresh = subscribePushTokenRefresh();

    const connectSocket = async () => {
      const token = await getStorageItem('crm_token').catch(() => null);
      if (cancelled || !token) return;

      if (socketRef.current) {
        socketRef.current.disconnect();
      }

      const sock = io(getDefaultSocketUrl(), {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 3000,
      });

      socketRef.current = sock;
      setSocket(sock);

      sock.on('connect', () => {
        if (!cancelled) setSocketConnected(true);
      });

      sock.on('disconnect', () => {
        if (!cancelled) setSocketConnected(false);
      });

      sock.on('connect_error', () => {
        if (!cancelled) setSocketConnected(false);
      });

      sock.on('user_online', (data: { userId?: string | number }) => {
        if (cancelled || data?.userId == null) return;
        setOnlineUserIds((prev) => {
          const next = new Set(prev);
          next.add(String(data.userId));
          return next;
        });
      });

      sock.on('user_offline', (data: { userId?: string | number }) => {
        if (cancelled || data?.userId == null) return;
        setOnlineUserIds((prev) => {
          if (!prev.has(String(data.userId))) return prev;
          const next = new Set(prev);
          next.delete(String(data.userId));
          return next;
        });
      });

      sock.on('new_message', (msg: ChatMessageItem) => {
        if (cancelled || !msg) return;
        const myId = currentUserIdRef.current;
        const senderId = String(msg.sender_id);
        const receiverId = String(msg.receiver_id);
        const isIncoming = myId ? senderId !== myId : true;
        const isViewingSender = activePartnerIdRef.current === senderId;

        if (isIncoming && !isViewingSender) {
          const matchedContact = contactsRef.current.find((c) => String(c.id) === senderId);
          const senderName = matchedContact
            ? `${matchedContact.first_name || ''} ${matchedContact.last_name || ''}`.trim() ||
              matchedContact.email ||
              `User #${senderId}`
            : `User #${senderId}`;
          const preview =
            msg.message?.trim() ||
            (msg.attachment_name ? `📎 ${msg.attachment_name}` : 'New message');

          if (AppState.currentState !== 'active') {
            showLocalSystemNotification(
              senderName,
              preview,
              `dhurandhar://shared/chat?userId=${senderId}`,
              false
            );
          } else {
            Vibration.vibrate([0, 140, 80, 140]);
            setIncomingToast({
              id: String(msg.id || Date.now()),
              senderId,
              senderName,
              text: preview,
            });
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => {
              setIncomingToast(null);
            }, 5000);
          }
        }

        setContacts((prev) => {
          const partnerId = isIncoming ? senderId : receiverId;
          const exists = prev.some((c) => String(c.id) === partnerId);
          if (!exists) {
            void refreshContacts(true);
            return prev;
          }
          const updated = prev.map((c) => {
            if (String(c.id) !== partnerId) return c;
            return {
              ...c,
              last_message_time: msg.created_at || new Date().toISOString(),
              last_message: msg.message || msg.attachment_name || c.last_message,
              unread_count:
                isIncoming && !isViewingSender ? (Number(c.unread_count) || 0) + 1 : c.unread_count,
            };
          });
          return [...updated].sort((a, b) => {
            const ta = a.last_message_time ? new Date(a.last_message_time).getTime() : 0;
            const tb = b.last_message_time ? new Date(b.last_message_time).getTime() : 0;
            if (tb !== ta) return tb - ta;
            return String(a.first_name || '').localeCompare(String(b.first_name || ''));
          });
        });
      });

      sock.on('call-made', (data: any) => {
        if (cancelled || !data?.from) return;
        const fromId = String(data.from);
        if (callStateRef.current !== 'idle') {
          sock.emit('reject-call', { to: fromId });
          return;
        }
        if (AppState.currentState !== 'active') {
          showLocalSystemNotification(
            data.callerName || `User #${fromId}`,
            data.isVideo ? 'Incoming Video Call' : 'Incoming Voice Call',
            `dhurandhar://shared/chat?userId=${fromId}`,
            true
          );
        }
        Vibration.vibrate([0, 450, 250, 450, 250, 450], true);
        setCallData({
          peerId: fromId,
          peerName: data.callerName || `User #${fromId}`,
          callerName: data.callerName || `User #${fromId}`,
          isVideo: Boolean(data.isVideo),
          isIncoming: true,
          offer: data.offer,
        });
        setCallState('ringing');
      });

      const forwardSignal = (
        type: 'answer-made' | 'ice-candidate' | 'call-rejected' | 'call-ended' | 'call-failed'
      ) => (payload: any) => {
        if (cancelled) return;
        signalListenersRef.current.forEach((fn) => fn({ type, payload }));
        if (type === 'call-rejected' || type === 'call-ended') {
          Vibration.cancel();
          setCallState('idle');
          setCallData(null);
        } else if (type === 'call-failed') {
          Vibration.cancel();
          setCallData((prev) =>
            prev ? { ...prev, error: payload?.reason || 'User is unavailable' } : prev
          );
          setTimeout(() => {
            setCallState('idle');
            setCallData(null);
          }, 2200);
        }
      };

      sock.on('answer-made', forwardSignal('answer-made'));
      sock.on('ice-candidate', forwardSignal('ice-candidate'));
      sock.on('call-rejected', forwardSignal('call-rejected'));
      sock.on('call-ended', forwardSignal('call-ended'));
      sock.on('call-failed', forwardSignal('call-failed'));
    };

    void connectSocket();

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshContacts(true);
        if (socketRef.current && !socketRef.current.connected) {
          socketRef.current.connect();
        }
      }
    });

    const fallbackPoll = setInterval(() => {
      if (!socketRef.current?.connected && AppState.currentState === 'active') {
        void refreshContacts(true);
      }
    }, 30000);

    return () => {
      cancelled = true;
      Vibration.cancel();
      unsubTokenRefresh();
      appSub.remove();
      clearInterval(fallbackPoll);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocket(null);
      setSocketConnected(false);
    };
  }, [authLoading, user, refreshContacts]);

  const totalUnreadCount = useMemo(
    () => contacts.reduce((sum, c) => sum + (Number(c.unread_count) || 0), 0),
    [contacts]
  );

  return (
    <ChatContext.Provider
      value={{
        socket,
        socketConnected,
        contacts,
        contactsLoading,
        totalUnreadCount,
        onlineUserIds,
        incomingToast,
        dismissIncomingToast,
        refreshContacts,
        setContacts,
        setActivePartnerId,
        markContactReadLocal,
        emitTyping,
        callState,
        callData,
        initiateCall,
        acceptCall,
        rejectCall,
        endCall,
        setCallConnected,
        emitCallOffer,
        emitCallAnswer,
        emitIceCandidate,
        subscribeCallSignals,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};
