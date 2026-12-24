const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const mediasoup = require('mediasoup');
require('dotenv').config();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const ANNOUNCED_IP = process.env.ANNOUNCED_IP || null;
const ENABLE_MEDIASOUP = String(process.env.ENABLE_MEDIASOUP || 'true').toLowerCase() !== 'false';

// Enable CORS for Express REST endpoints
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST']
}));
app.use(express.json());

// Socket.io setup with CORS
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  pingTimeout: 60000
});

// =====================
// mediasoup Configuration
// =====================
const mediasoupConfig = {
  worker: {
    rtcMinPort: 10000,
    rtcMaxPort: 10100,
    logLevel: 'warn',
    logTags: ['info', 'ice', 'dtls', 'rtp', 'srtp', 'rtcp']
  },
  router: {
    mediaCodecs: [
      {
        kind: 'audio',
        mimeType: 'audio/opus',
        clockRate: 48000,
        channels: 2
      },
      {
        kind: 'video',
        mimeType: 'video/VP8',
        clockRate: 90000,
        parameters: { 'x-google-start-bitrate': 1000 }
      },
      {
        kind: 'video',
        mimeType: 'video/VP9',
        clockRate: 90000,
        parameters: { 'profile-id': 2, 'x-google-start-bitrate': 1000 }
      },
      {
        kind: 'video',
        mimeType: 'video/H264',
        clockRate: 90000,
        parameters: {
          'packetization-mode': 1,
          'profile-level-id': '4d0032',
          'level-asymmetry-allowed': 1,
          'x-google-start-bitrate': 1000
        }
      }
    ]
  },
  webRtcTransport: {
    listenIps: [
      { ip: '0.0.0.0', announcedIp: ANNOUNCED_IP } // Set ANNOUNCED_IP in .env for production VPS NAT
    ],
    maxIncomingBitrate: 1500000,
    initialAvailableOutgoingBitrate: 1000000,
    enableUdp: true,
    enableTcp: true,
    preferUdp: true
  }
};

// mediasoup workers and meeting rooms
let mediasoupWorkers = [];
let nextWorkerIdx = 0;

// Meeting rooms: meetingCode -> { router, peers: Map<socketId, peerData> }
const meetingRooms = new Map();

// Create mediasoup workers
async function createWorkers() {
  const numWorkers = 1; // Single worker is enough for small CRM
  for (let i = 0; i < numWorkers; i++) {
    const worker = await mediasoup.createWorker(mediasoupConfig.worker);
    worker.on('died', () => {
      console.error('[mediasoup] Worker died, restarting...');
      setTimeout(() => createWorkers(), 2000);
    });
    mediasoupWorkers.push(worker);
    console.log(`[mediasoup] Worker ${i} created (pid: ${worker.pid})`);
  }
}

function getNextWorker() {
  const worker = mediasoupWorkers[nextWorkerIdx];
  nextWorkerIdx = (nextWorkerIdx + 1) % mediasoupWorkers.length;
  return worker;
}

// Get or create a meeting room
async function getOrCreateRoom(meetingCode) {
  if (meetingRooms.has(meetingCode)) {
    return meetingRooms.get(meetingCode);
  }

  const worker = getNextWorker();
  const router = await worker.createRouter({ mediaCodecs: mediasoupConfig.router.mediaCodecs });

  const room = {
    router,
    peers: new Map(), // socketId -> { userId, userName, transports: Map, producers: Map, consumers: Map }
    chatHistory: []
  };

  meetingRooms.set(meetingCode, room);
  console.log(`[Meeting] Created room: ${meetingCode}`);
  return room;
}

// Create a WebRTC transport for a peer
async function createWebRtcTransport(router) {
  const transport = await router.createWebRtcTransport(mediasoupConfig.webRtcTransport);

  transport.on('dtlsstatechange', (dtlsState) => {
    if (dtlsState === 'closed') {
      transport.close();
    }
  });

  return {
    transport,
    params: {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
      sctpParameters: transport.sctpParameters
    }
  };
}

// Middleware for JWT authorization of socket connections
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.query?.token;
  
  if (!token) {
    return next(new Error('Authentication error: Token required'));
  }
  
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.user_id) {
      return next(new Error('Authentication error: Invalid payload'));
    }
    
    socket.userId = decoded.user_id;
    socket.userRole = decoded.role;
    socket.tenantId = decoded.tenant_id ? String(decoded.tenant_id) : '1';
    next();
  } catch (err) {
    console.error('Socket authentication failed:', err.message);
    return next(new Error('Authentication error: Invalid or expired token'));
  }
});

// Map to track online status (userId -> Set of socketIds)
const activeUsers = new Map();

io.on('connection', (socket) => {
  const userId = String(socket.userId);
  console.log(`User connected: ID: ${userId} (Role: ${socket.userRole}) [Socket: ${socket.id}]`);
  
  // Track active socket connection
  if (!activeUsers.has(userId)) {
    activeUsers.set(userId, new Set());
  }
  activeUsers.get(userId).add(socket.id);
  
  // Join a room unique to this user ID and tenant
  socket.join(`user_${userId}`);
  socket.join(`tenant_${socket.tenantId}`);
  if (socket.userRole === 'Superadmin') {
    socket.join('superadmin_room');
  }
  
  // Broadcast online presence
  socket.broadcast.emit('user_online', { userId, status: 'online' });
  
  // ==============================
  // WebRTC 1:1 Call Signaling Events (existing)
  // ==============================
  
  socket.on('call-user', (data) => {
    const { offer, isVideo, callerName } = data;
    const userToCall = String(data.userToCall);
    console.log(`[Call] User ${userId} is calling User ${userToCall}`);
    
    if (activeUsers.has(userToCall) && activeUsers.get(userToCall).size > 0) {
      io.to(`user_${userToCall}`).emit('call-made', {
        offer,
        from: userId,
        callerName: callerName || 'Someone',
        isVideo
      });
    } else {
      socket.emit('call-failed', { reason: 'User is offline', to: userToCall });
    }
  });
  
  socket.on('make-answer', (data) => {
    const { answer } = data;
    const to = String(data.to);
    console.log(`[Call] User ${userId} answered call from User ${to}`);
    io.to(`user_${to}`).emit('answer-made', {
      answer,
      from: userId
    });
  });
  
  socket.on('ice-candidate', (data) => {
    const { candidate } = data;
    const to = String(data.to);
    io.to(`user_${to}`).emit('ice-candidate', {
      candidate,
      from: userId
    });
  });
  
  socket.on('reject-call', (data) => {
    const to = String(data.to);
    console.log(`[Call] User ${userId} rejected call from User ${to}`);
    io.to(`user_${to}`).emit('call-rejected', {
      from: userId
    });
  });
  
  socket.on('end-call', (data) => {
    const to = String(data.to);
    console.log(`[Call] User ${userId} ended call with User ${to}`);
    io.to(`user_${to}`).emit('call-ended', {
      from: userId
    });
  });

  socket.on('typing', (data) => {
    const { isTyping } = data;
    const to = String(data.to);
    io.to(`user_${to}`).emit('typing', {
      from: userId,
      isTyping
    });
  });

  // Real-Time Location Tracking Relay
  socket.on('location:request-ping', (data = {}) => {
    if (!['Admin', 'Manager', 'Superadmin'].includes(socket.userRole)) return;
    const targetUserId = data.targetUserId ? String(data.targetUserId) : null;
    if (!targetUserId) return;
    io.to(`user_${targetUserId}`).emit('location:ping-requested', {
      requestId: data.requestId || null,
      requestedBy: userId,
    });
  });

  socket.on('location:report', (payload = {}) => {
    const out = {
      userId,
      tenantId: socket.tenantId,
      ...(payload || {}),
    };
    io.to(`tenant_${socket.tenantId}`).emit('location:user-updated', out);
    io.to('superadmin_room').emit('location:user-updated', out);
  });

  // ==============================
  // Meeting Room Events (mediasoup)
  // ==============================

  // Join a meeting room
  socket.on('meeting:join', async (data, callback) => {
    const { meetingCode, userName } = data;
    console.log(`[Meeting] User ${userId} (${userName}) joining room: ${meetingCode}`);

    try {
      const room = await getOrCreateRoom(meetingCode);

      // Add peer to room
      room.peers.set(socket.id, {
        userId,
        userName: userName || `User #${userId}`,
        transports: new Map(),
        producers: new Map(),
        consumers: new Map()
      });

      socket.join(`meeting_${meetingCode}`);
      socket.meetingCode = meetingCode;

      // Notify others in the room
      socket.to(`meeting_${meetingCode}`).emit('meeting:user-joined', {
        socketId: socket.id,
        userId,
        userName: userName || `User #${userId}`
      });

      // Return router RTP capabilities and existing peers
      const existingPeers = [];
      for (const [sid, peer] of room.peers) {
        if (sid !== socket.id) {
          const producerList = [];
          for (const [prodId, prod] of peer.producers) {
            producerList.push({ producerId: prodId, kind: prod.kind });
          }
          existingPeers.push({
            socketId: sid,
            userId: peer.userId,
            userName: peer.userName,
            producers: producerList
          });
        }
      }

      callback({
        rtpCapabilities: room.router.rtpCapabilities,
        existingPeers,
        chatHistory: room.chatHistory.slice(-50) // Last 50 messages
      });

    } catch (err) {
      console.error('[Meeting] Error joining room:', err);
      callback({ error: err.message });
    }
  });

  // Create a WebRTC transport (send or receive)
  socket.on('meeting:createTransport', async (data, callback) => {
    const { meetingCode, direction } = data; // direction: 'send' | 'recv'

    try {
      const room = meetingRooms.get(meetingCode);
      if (!room) return callback({ error: 'Room not found' });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found in room' });

      const { transport, params } = await createWebRtcTransport(room.router);
      peer.transports.set(transport.id, transport);

      console.log(`[Meeting] Created ${direction} transport ${transport.id} for user ${userId}`);

      callback({ params });
    } catch (err) {
      console.error('[Meeting] Error creating transport:', err);
      callback({ error: err.message });
    }
  });

  // Connect a transport (DTLS handshake)
  socket.on('meeting:connectTransport', async (data, callback) => {
    const { meetingCode, transportId, dtlsParameters } = data;

    try {
      const room = meetingRooms.get(meetingCode);
      if (!room) return callback({ error: 'Room not found' });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found' });

      const transport = peer.transports.get(transportId);
      if (!transport) return callback({ error: 'Transport not found' });

      await transport.connect({ dtlsParameters });
      console.log(`[Meeting] Connected transport ${transportId} for user ${userId}`);

      callback({ success: true });
    } catch (err) {
      console.error('[Meeting] Error connecting transport:', err);
      callback({ error: err.message });
    }
  });

  // Produce (send media to server)
  socket.on('meeting:produce', async (data, callback) => {
    const { meetingCode, transportId, kind, rtpParameters, appData } = data;

    try {
      const room = meetingRooms.get(meetingCode);
      if (!room) return callback({ error: 'Room not found' });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found' });

      const transport = peer.transports.get(transportId);
      if (!transport) return callback({ error: 'Transport not found' });

      const producer = await transport.produce({ kind, rtpParameters, appData });
      peer.producers.set(producer.id, producer);

      producer.on('transportclose', () => {
        producer.close();
        peer.producers.delete(producer.id);
      });

      console.log(`[Meeting] User ${userId} started producing ${kind} (${producer.id})`);

      // Notify others about the new producer
      socket.to(`meeting_${meetingCode}`).emit('meeting:new-producer', {
        socketId: socket.id,
        producerId: producer.id,
        kind,
        userId: peer.userId,
        userName: peer.userName
      });

      callback({ producerId: producer.id });
    } catch (err) {
      console.error('[Meeting] Error producing:', err);
      callback({ error: err.message });
    }
  });

  // Consume (receive media from server)
  socket.on('meeting:consume', async (data, callback) => {
    const { meetingCode, producerId, rtpCapabilities } = data;

    try {
      const room = meetingRooms.get(meetingCode);
      if (!room) return callback({ error: 'Room not found' });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found' });

      if (!room.router.canConsume({ producerId, rtpCapabilities })) {
        return callback({ error: 'Cannot consume' });
      }

      // Find a recv transport for this peer
      let recvTransport = null;
      for (const [, t] of peer.transports) {
        if (t.appData && t.appData.direction === 'recv') {
          recvTransport = t;
          break;
        }
      }
      // If no explicit recv transport, use the last one created
      if (!recvTransport) {
        const transportsArr = [...peer.transports.values()];
        recvTransport = transportsArr[transportsArr.length - 1];
      }
      if (!recvTransport) return callback({ error: 'No recv transport' });

      const consumer = await recvTransport.consume({
        producerId,
        rtpCapabilities,
        paused: true // Start paused, resume after client is ready
      });

      peer.consumers.set(consumer.id, consumer);

      consumer.on('transportclose', () => {
        consumer.close();
        peer.consumers.delete(consumer.id);
      });

      consumer.on('producerclose', () => {
        consumer.close();
        peer.consumers.delete(consumer.id);
        socket.emit('meeting:consumer-closed', { consumerId: consumer.id });
      });

      callback({
        consumerId: consumer.id,
        producerId,
        kind: consumer.kind,
        rtpParameters: consumer.rtpParameters
      });
    } catch (err) {
      console.error('[Meeting] Error consuming:', err);
      callback({ error: err.message });
    }
  });

  // Resume a consumer
  socket.on('meeting:resumeConsumer', async (data, callback) => {
    const { meetingCode, consumerId } = data;

    try {
      const room = meetingRooms.get(meetingCode);
      if (!room) return callback({ error: 'Room not found' });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found' });

      const consumer = peer.consumers.get(consumerId);
      if (!consumer) return callback({ error: 'Consumer not found' });

      await consumer.resume();
      callback({ success: true });
    } catch (err) {
      console.error('[Meeting] Error resuming consumer:', err);
      callback({ error: err.message });
    }
  });

  // Close a producer (e.g., when muting)
  socket.on('meeting:closeProducer', async (data) => {
    const { meetingCode, producerId } = data;

    const room = meetingRooms.get(meetingCode);
    if (!room) return;

    const peer = room.peers.get(socket.id);
    if (!peer) return;

    const producer = peer.producers.get(producerId);
    if (producer) {
      producer.close();
      peer.producers.delete(producerId);
      console.log(`[Meeting] User ${userId} closed producer ${producerId}`);
      
      socket.to(`meeting_${meetingCode}`).emit('meeting:producer-closed', {
        socketId: socket.id,
        producerId
      });
    }
  });

  // Pause/resume a producer (mute without removing)
  socket.on('meeting:pauseProducer', async (data) => {
    const { meetingCode, producerId } = data;
    const room = meetingRooms.get(meetingCode);
    if (!room) return;
    const peer = room.peers.get(socket.id);
    if (!peer) return;
    const producer = peer.producers.get(producerId);
    if (producer) {
      await producer.pause();
      socket.to(`meeting_${meetingCode}`).emit('meeting:producer-paused', {
        socketId: socket.id,
        producerId,
        kind: producer.kind
      });
    }
  });

  socket.on('meeting:resumeProducer', async (data) => {
    const { meetingCode, producerId } = data;
    const room = meetingRooms.get(meetingCode);
    if (!room) return;
    const peer = room.peers.get(socket.id);
    if (!peer) return;
    const producer = peer.producers.get(producerId);
    if (producer) {
      await producer.resume();
      socket.to(`meeting_${meetingCode}`).emit('meeting:producer-resumed', {
        socketId: socket.id,
        producerId,
        kind: producer.kind
      });
    }
  });

  // In-meeting chat
  socket.on('meeting:chat', (data) => {
    const { meetingCode, message } = data;
    const room = meetingRooms.get(meetingCode);
    if (!room) return;

    const peer = room.peers.get(socket.id);
    if (!peer) return;

    const chatMsg = {
      userId: peer.userId,
      userName: peer.userName,
      message,
      timestamp: new Date().toISOString()
    };

    room.chatHistory.push(chatMsg);

    io.to(`meeting_${meetingCode}`).emit('meeting:chat', chatMsg);
  });

  // Lobby notification
  socket.on('meeting:lobby-request', (data) => {
    const { meetingCode, userName, participantId } = data;
    // Notify the host
    const room = meetingRooms.get(meetingCode);
    if (room) {
      for (const [sid, peer] of room.peers) {
        // The first peer or host receives lobby requests
        io.to(sid).emit('meeting:lobby-request', {
          userId,
          userName: userName || `User #${userId}`,
          socketId: socket.id,
          participantId
        });
        break; // Only notify the first peer (host)
      }
    }
    // Also broadcast to the user's own room for host
    socket.to(`meeting_${meetingCode}`).emit('meeting:lobby-request', {
      userId,
      userName: userName || `User #${userId}`,
      socketId: socket.id,
      participantId
    });
  });

  // Host admits from lobby
  socket.on('meeting:admit', (data) => {
    const { socketId, meetingCode } = data;
    io.to(socketId).emit('meeting:admitted', { meetingCode });
  });

  // Host denies from lobby
  socket.on('meeting:deny', (data) => {
    const { socketId } = data;
    io.to(socketId).emit('meeting:denied');
  });

  // Host kicks
  socket.on('meeting:kick', (data) => {
    const { socketId, meetingCode } = data;
    io.to(socketId).emit('meeting:kicked');
    // Clean up the kicked peer
    const room = meetingRooms.get(meetingCode);
    if (room && room.peers.has(socketId)) {
      cleanupMeetingPeer(meetingCode, socketId);
    }
  });

  // Host ends meeting
  socket.on('meeting:end', (data) => {
    const { meetingCode } = data;
    console.log(`[Meeting] Host ${userId} ended meeting ${meetingCode}`);
    io.to(`meeting_${meetingCode}`).emit('meeting:ended');
    
    // Clean up the entire room
    const room = meetingRooms.get(meetingCode);
    if (room) {
      for (const [sid] of room.peers) {
        cleanupMeetingPeer(meetingCode, sid);
      }
      room.router.close();
      meetingRooms.delete(meetingCode);
    }
  });

  // Leave meeting
  socket.on('meeting:leave', (data) => {
    const { meetingCode } = data;
    console.log(`[Meeting] User ${userId} left meeting ${meetingCode}`);
    cleanupMeetingPeer(meetingCode, socket.id);
    socket.leave(`meeting_${meetingCode}`);
    
    socket.to(`meeting_${meetingCode}`).emit('meeting:user-left', {
      socketId: socket.id,
      userId
    });

    // If room is empty, clean it up
    const room = meetingRooms.get(meetingCode);
    if (room && room.peers.size === 0) {
      room.router.close();
      meetingRooms.delete(meetingCode);
      console.log(`[Meeting] Room ${meetingCode} closed (empty)`);
    }
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    console.log(`User disconnected: ID: ${userId} [Socket: ${socket.id}]`);
    const userSockets = activeUsers.get(userId);
    if (userSockets) {
      userSockets.delete(socket.id);
      if (userSockets.size === 0) {
        activeUsers.delete(userId);
        socket.broadcast.emit('user_offline', { userId, status: 'offline' });
      }
    }

    // Clean up meeting peer if in a meeting
    if (socket.meetingCode) {
      const meetingCode = socket.meetingCode;
      cleanupMeetingPeer(meetingCode, socket.id);
      
      socket.to(`meeting_${meetingCode}`).emit('meeting:user-left', {
        socketId: socket.id,
        userId
      });

      const room = meetingRooms.get(meetingCode);
      if (room && room.peers.size === 0) {
        room.router.close();
        meetingRooms.delete(meetingCode);
        console.log(`[Meeting] Room ${meetingCode} closed (empty after disconnect)`);
      }
    }
  });
});

// Clean up a peer's mediasoup resources
function cleanupMeetingPeer(meetingCode, socketId) {
  const room = meetingRooms.get(meetingCode);
  if (!room) return;

  const peer = room.peers.get(socketId);
  if (!peer) return;

  // Close all consumers
  for (const [, consumer] of peer.consumers) {
    consumer.close();
  }
  // Close all producers
  for (const [, producer] of peer.producers) {
    producer.close();
  }
  // Close all transports
  for (const [, transport] of peer.transports) {
    transport.close();
  }

  room.peers.delete(socketId);
}

// Private Webhook API for the PHP backend to relay database updates to sockets
app.post('/api/webhook/new-message', (req, res) => {
  const { message, secret } = req.body;
  
  if (!secret || secret !== WEBHOOK_SECRET) {
    return res.status(401).json({ success: false, error: 'Unauthorized webhook secret' });
  }
  
  if (!message || !message.sender_id || !message.receiver_id) {
    return res.status(400).json({ success: false, error: 'Invalid message structure' });
  }
  
  const senderId = message.sender_id;
  const receiverId = message.receiver_id;
  
  console.log(`[Webhook] Relaying message from ${senderId} to ${receiverId}`);
  
  io.to(`user_${receiverId}`).emit('new_message', message);
  io.to(`user_${senderId}`).emit('new_message', message);
  
  return res.json({ success: true });
});

// Broadcast app update releases & backend header banner notices to connected clients
app.post('/api/webhook/app-broadcast', (req, res) => {
  const { event, tenant_id, payload, secret } = req.body || {};

  if (!secret || secret !== WEBHOOK_SECRET) {
    return res.status(401).json({ success: false, error: 'Unauthorized webhook secret' });
  }

  const evtName = String(event || 'app:notices-updated');
  const tid = Number(tenant_id || 0);
  if (tid > 0) {
    io.to(`tenant_${tid}`).emit(evtName, payload || {});
  } else {
    io.emit(evtName, payload || {});
  }

  return res.json({ success: true, event: evtName, tenant_id: tid });
});

// Webhook for marking messages as read
app.post('/api/webhook/mark-read', (req, res) => {
  const { sender_id, receiver_id, secret } = req.body;
  
  if (!secret || secret !== WEBHOOK_SECRET) {
    return res.status(401).json({ success: false, error: 'Unauthorized webhook secret' });
  }
  
  if (!sender_id || !receiver_id) {
    return res.status(400).json({ success: false, error: 'Invalid parameters' });
  }
  
  console.log(`[Webhook] Mark read: sender_id ${sender_id} has been read by receiver_id ${receiver_id}`);
  
  io.to(`user_${sender_id}`).emit('message_read', {
    reader_id: receiver_id
  });
  
  return res.json({ success: true });
});

// Basic Health Check Endpoints
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'dhurandhar-socket-connections',
    online_users: activeUsers.size,
    active_meetings: meetingRooms.size
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    online_users: activeUsers.size,
    active_meetings: meetingRooms.size,
    mediasoup_workers: mediasoupWorkers.length
  });
});

// Start server with mediasoup workers (graceful fallback if native mediasoup binary is unavailable)
(async () => {
  if (ENABLE_MEDIASOUP) {
    try {
      await createWorkers();
    } catch (err) {
      console.error('[mediasoup] Worker init failed (Socket.IO and webhooks will still run):', err.message);
    }
  }
  server.listen(PORT, () => {
    console.log(`Dhurandhar Socket Server running on port ${PORT}`);
    console.log(`[mediasoup] ${mediasoupWorkers.length} worker(s) ready`);
  });
})();
