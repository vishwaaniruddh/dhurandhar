import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  PermissionsAndroid,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import {
  Phone,
  PhoneOff,
  Video,
  Mic,
  MicOff,
  VideoOff,
  Lock,
} from 'lucide-react-native';
import { useChat } from '../../context/ChatContext';

function buildWebRtcHtml(params: {
  isVideo: boolean;
  isIncoming: boolean;
  offer: any;
  peerName: string;
}): string {
  const safeConfig = JSON.stringify({
    isVideo: params.isVideo,
    isIncoming: params.isIncoming,
    offer: params.offer || null,
    peerName: params.peerName,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%; height: 100%;
      background: #0F172A; color: #FFFFFF;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      overflow: hidden;
    }
    .stage {
      position: relative; width: 100%; height: 100%;
      display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at top, #1E293B, #090D16);
    }
    video#remoteVideo {
      width: 100%; height: 100%; object-fit: cover;
      display: none;
    }
    video#localVideo {
      position: absolute; top: 16px; right: 16px;
      width: 110px; height: 156px; object-fit: cover;
      border-radius: 14px; border: 2px solid rgba(255,255,255,0.28);
      background: #1E293B; z-index: 10; transform: scaleX(-1);
      display: none;
    }
    .avatar-box {
      display: flex; flex-direction: column; align-items: center; gap: 14px;
      text-align: center; padding: 24px;
    }
    .avatar {
      width: 108px; height: 108px; border-radius: 54px;
      background: linear-gradient(135deg, #1D4ED8, #059669);
      display: flex; align-items: center; justify-content: center;
      font-size: 40px; font-weight: 800; color: #fff;
      box-shadow: 0 0 0 12px rgba(29, 78, 216, 0.16);
    }
    .status { font-size: 13px; color: #94A3B8; font-weight: 600; }
  </style>
</head>
<body>
  <div class="stage">
    <video id="remoteVideo" autoplay playsinline></video>
    <video id="localVideo" autoplay playsinline muted></video>
    <div id="avatarBox" class="avatar-box">
      <div class="avatar" id="avatarInitials">U</div>
      <div class="status" id="statusText">Connecting secure audio/video...</div>
    </div>
  </div>
  <script>
    (function() {
      const cfg = ${safeConfig};
      const remoteVideo = document.getElementById('remoteVideo');
      const localVideo = document.getElementById('localVideo');
      const avatarBox = document.getElementById('avatarBox');
      const avatarInitials = document.getElementById('avatarInitials');
      const statusText = document.getElementById('statusText');

      const initials = (cfg.peerName || 'U').split(' ').filter(Boolean).map(p => p[0]).slice(0,2).join('').toUpperCase() || 'U';
      avatarInitials.textContent = initials;

      let pc = null;
      let localStream = null;
      let pendingIce = [];

      function post(type, payload) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type, payload }));
        }
      }

      async function createPeer() {
        pc = new RTCPeerConnection({
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' }
          ]
        });

        localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

        pc.ontrack = (e) => {
          const stream = e.streams && e.streams[0];
          if (stream) {
            remoteVideo.srcObject = stream;
            if (cfg.isVideo && stream.getVideoTracks().length > 0) {
              remoteVideo.style.display = 'block';
              avatarBox.style.display = 'none';
            } else {
              // Keep hidden audio element playing while showing avatar
              remoteVideo.style.display = 'block';
              remoteVideo.style.width = '1px';
              remoteVideo.style.height = '1px';
              remoteVideo.style.opacity = '0.01';
              statusText.textContent = 'Voice connected';
            }
            post('connected', {});
          }
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            post('ice-candidate', e.candidate);
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            statusText.textContent = cfg.isVideo ? 'Video connected' : 'Voice connected';
            post('connected', {});
          } else if (pc.connectionState === 'failed') {
            statusText.textContent = 'Connection lost';
          }
        };
      }

      async function boot() {
        try {
          localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: cfg.isVideo ? { facingMode: 'user' } : false
          });
          if (cfg.isVideo) {
            localVideo.srcObject = localStream;
            localVideo.style.display = 'block';
          }

          await createPeer();

          if (cfg.isIncoming && cfg.offer) {
            await pc.setRemoteDescription(new RTCSessionDescription(cfg.offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            post('answer', answer);
            while (pendingIce.length > 0) {
              const cand = pendingIce.shift();
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
          } else {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            post('offer', offer);
            statusText.textContent = 'Ringing...';
          }
        } catch (err) {
          statusText.textContent = 'Camera/Mic permission error: ' + (err && err.message ? err.message : err);
          post('error', err && err.message ? err.message : 'Media access failed');
        }
      }

      window.__handleSignal = async function(msg) {
        try {
          if (!pc) return;
          if (msg.type === 'answer-made' && msg.payload && msg.payload.answer) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.answer));
            while (pendingIce.length > 0) {
              const cand = pendingIce.shift();
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            post('connected', {});
          } else if (msg.type === 'ice-candidate' && msg.payload && msg.payload.candidate) {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate)).catch(() => {});
            } else {
              pendingIce.push(msg.payload.candidate);
            }
          } else if (msg.type === 'toggle-mute') {
            if (localStream) {
              localStream.getAudioTracks().forEach(t => { t.enabled = !msg.muted; });
            }
          } else if (msg.type === 'toggle-video') {
            if (localStream) {
              localStream.getVideoTracks().forEach(t => { t.enabled = !msg.cameraOff; });
            }
          } else if (msg.type === 'cleanup') {
            if (localStream) localStream.getTracks().forEach(t => t.stop());
            if (pc) pc.close();
          }
        } catch (e) {}
      };

      boot();
    })();
  </script>
</body>
</html>`;
}

export const CallModal: React.FC = () => {
  const {
    callState,
    callData,
    acceptCall,
    rejectCall,
    endCall,
    setCallConnected,
    emitCallOffer,
    emitCallAnswer,
    emitIceCandidate,
    subscribeCallSignals,
  } = useChat();

  const NativeWebView = WebView as unknown as React.ComponentType<any>;
  const webViewRef = useRef<any>(null);
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  const visible = callState !== 'idle' && Boolean(callData);
  const shouldRunWebRtc = callState === 'dialing' || callState === 'connected';

  useEffect(() => {
    if (!visible) {
      setPermissionsReady(false);
      setIsMuted(false);
      setIsCameraOff(false);
      setSeconds(0);
      setLocalError(null);
      return;
    }

    const requestMediaPermissions = async () => {
      if (Platform.OS !== 'android') {
        setPermissionsReady(true);
        return;
      }
      try {
        const perms: any[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
        if (callData?.isVideo) {
          perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
        }
        const results = await PermissionsAndroid.requestMultiple(perms);
        const micOk =
          results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
          PermissionsAndroid.RESULTS.GRANTED;
        const camOk =
          !callData?.isVideo ||
          results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
        if (!micOk || !camOk) {
          setLocalError(
            callData?.isVideo
              ? 'Microphone & Camera permissions are required for video calls.'
              : 'Microphone permission is required for voice calls.'
          );
        } else {
          setLocalError(null);
          setPermissionsReady(true);
        }
      } catch {
        setPermissionsReady(true);
      }
    };

    if (shouldRunWebRtc) {
      void requestMediaPermissions();
    }
  }, [visible, shouldRunWebRtc, callData?.isVideo]);

  useEffect(() => {
    if (callState !== 'connected') {
      setSeconds(0);
      return;
    }
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [callState]);

  useEffect(() => {
    if (!shouldRunWebRtc) return;
    return subscribeCallSignals((evt) => {
      const js = `window.__handleSignal && window.__handleSignal(${JSON.stringify(evt)}); true;`;
      webViewRef.current?.injectJavaScript(js);
    });
  }, [shouldRunWebRtc, subscribeCallSignals]);

  const html = useMemo(() => {
    if (!callData || !shouldRunWebRtc || !permissionsReady) return '';
    return buildWebRtcHtml({
      isVideo: callData.isVideo,
      isIncoming: callData.isIncoming,
      offer: callData.offer,
      peerName: callData.peerName,
    });
  }, [callData?.peerId, callData?.isVideo, callData?.isIncoming, shouldRunWebRtc, permissionsReady]);

  if (!visible || !callData) return null;

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const rem = (sec % 60).toString().padStart(2, '0');
    return `${mins}:${rem}`;
  };

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'offer') {
        emitCallOffer(callData.peerId, msg.payload, callData.isVideo, callData.callerName);
      } else if (msg.type === 'answer') {
        emitCallAnswer(callData.peerId, msg.payload);
      } else if (msg.type === 'ice-candidate') {
        emitIceCandidate(callData.peerId, msg.payload);
      } else if (msg.type === 'connected') {
        setCallConnected();
      } else if (msg.type === 'error') {
        setLocalError(String(msg.payload || 'Call setup failed'));
      }
    } catch {
      // ignore invalid message
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    webViewRef.current?.injectJavaScript(
      `window.__handleSignal && window.__handleSignal({ type: 'toggle-mute', muted: ${next} }); true;`
    );
  };

  const toggleVideo = () => {
    const next = !isCameraOff;
    setIsCameraOff(next);
    webViewRef.current?.injectJavaScript(
      `window.__handleSignal && window.__handleSignal({ type: 'toggle-video', cameraOff: ${next} }); true;`
    );
  };

  const initials =
    callData.peerName
      .split(' ')
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: '#0F172A' }}>
        {/* Top Call Info Header */}
        <View
          style={{
            paddingHorizontal: 18,
            paddingVertical: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottomWidth: 1,
            borderBottomColor: 'rgba(255,255,255,0.08)',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {callData.isVideo ? (
              <Video size={18} color="#38BDF8" />
            ) : (
              <Phone size={18} color="#34D399" />
            )}
            <View>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#FFFFFF' }}>
                {callData.peerName}
              </Text>
              <Text style={{ fontSize: 12, color: '#94A3B8', fontWeight: '600' }}>
                {callData.error || localError
                  ? callData.error || localError
                  : callState === 'ringing'
                  ? `Incoming ${callData.isVideo ? 'Video' : 'Voice'} Call...`
                  : callState === 'dialing'
                  ? 'Calling...'
                  : formatDuration(seconds)}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Lock size={12} color="#64748B" />
            <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '700' }}>WebRTC</Text>
          </View>
        </View>

        {/* Center Stage */}
        <View style={{ flex: 1 }}>
          {callState === 'ringing' ? (
            <View
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
                gap: 16,
              }}
            >
              <View
                style={{
                  width: 112,
                  height: 112,
                  borderRadius: 56,
                  backgroundColor: '#1D4ED8',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 4,
                  borderColor: 'rgba(56, 189, 248, 0.35)',
                }}
              >
                <Text style={{ fontSize: 38, fontWeight: '800', color: '#FFFFFF' }}>{initials}</Text>
              </View>
              <Text style={{ fontSize: 22, fontWeight: '800', color: '#FFFFFF' }}>
                {callData.peerName}
              </Text>
              <Text style={{ fontSize: 14, color: '#94A3B8' }}>
                {callData.isVideo ? 'Incoming Video Call' : 'Incoming Voice Call'}
              </Text>
            </View>
          ) : permissionsReady && html ? (
            <NativeWebView
              ref={webViewRef}
              originWhitelist={['*']}
              source={{ html, baseUrl: 'https://workforce.sarsspl.com' }}
              javaScriptEnabled
              domStorageEnabled
              mediaPlaybackRequiresUserAction={false}
              allowsInlineMediaPlayback
              onMessage={handleWebViewMessage}
              style={{ flex: 1, backgroundColor: '#0F172A' }}
            />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <ActivityIndicator color="#38BDF8" size="large" />
              <Text style={{ color: '#94A3B8', fontSize: 13 }}>
                {localError || 'Preparing audio/video...'}
              </Text>
            </View>
          )}
        </View>

        {/* Bottom Controls */}
        <View
          style={{
            paddingHorizontal: 24,
            paddingVertical: 20,
            backgroundColor: '#0B1120',
            borderTopWidth: 1,
            borderTopColor: 'rgba(255,255,255,0.08)',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-evenly',
          }}
        >
          {callState === 'ringing' ? (
            <>
              <TouchableOpacity
                onPress={rejectCall}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  backgroundColor: '#DC2626',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <PhoneOff size={26} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={acceptCall}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  backgroundColor: '#059669',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {callData.isVideo ? (
                  <Video size={26} color="#FFFFFF" />
                ) : (
                  <Phone size={26} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity
                onPress={toggleMute}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 26,
                  backgroundColor: isMuted ? '#F59E0B' : '#1E293B',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {isMuted ? (
                  <MicOff size={22} color="#FFFFFF" />
                ) : (
                  <Mic size={22} color="#FFFFFF" />
                )}
              </TouchableOpacity>

              {callData.isVideo ? (
                <TouchableOpacity
                  onPress={toggleVideo}
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    backgroundColor: isCameraOff ? '#F59E0B' : '#1E293B',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isCameraOff ? (
                    <VideoOff size={22} color="#FFFFFF" />
                  ) : (
                    <Video size={22} color="#FFFFFF" />
                  )}
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={() => {
                  webViewRef.current?.injectJavaScript(
                    `window.__handleSignal && window.__handleSignal({ type: 'cleanup' }); true;`
                  );
                  endCall();
                }}
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 30,
                  backgroundColor: '#DC2626',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <PhoneOff size={25} color="#FFFFFF" />
              </TouchableOpacity>
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
};
