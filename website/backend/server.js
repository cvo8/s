/**
 * FiveM Remote Management System - Backend Server
 * Express.js + Socket.io + MySQL
 */

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const helmet = require('helmet');
require('dotenv').config();

// ==================== INITIALIZATION ====================
const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: process.env.CLIENT_URL || 'http://localhost:3000',
        methods: ['GET', 'POST'],
        credentials: true
    }
});

// ==================== MIDDLEWARE ====================
app.use(helmet());
app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname, '../frontend')));

// ==================== CONFIG ====================
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret_key_change_this_in_production';
const API_TOKEN = process.env.REMOTE_MANAGER_TOKEN || 'default_secure_token_change_this';

const DB_CONFIG = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'dashboard',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

// ==================== LOGGER ====================
const logger = {
    log: (msg) => console.log(`[Dashboard] ${msg}`),
    error: (msg) => console.error(`[Dashboard] ERROR: ${msg}`),
    warn: (msg) => console.warn(`[Dashboard] WARN: ${msg}`),
    debug: (msg) => console.log(`[Dashboard] DEBUG: ${msg}`)
};

// ==================== DATABASE ====================
let dbPool;

async function initializeDatabase() {
    try {
        dbPool = mysql.createPool(DB_CONFIG);
        logger.log('Database pool created successfully');

        // Test connection
        const connection = await dbPool.getConnection();
        logger.log('Database connected successfully');
        connection.release();

        // Create tables if they don't exist
        await createTables();
    } catch (err) {
        logger.error(`Database initialization failed: ${err.message}`);
        process.exit(1);
    }
}

async function createTables() {
    try {
        const connection = await dbPool.getConnection();

        // Users table
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password_hash VARCHAR(255) NOT NULL,
                role ENUM('admin', 'moderator', 'viewer') DEFAULT 'viewer',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_login TIMESTAMP NULL
            )
        `);

        // Clients/Licenses table
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS clients (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                api_token VARCHAR(255) UNIQUE NOT NULL,
                server_name VARCHAR(100),
                server_host VARCHAR(100),
                status ENUM('active', 'inactive', 'suspended') DEFAULT 'active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_heartbeat TIMESTAMP NULL
            )
        `);

        // Console logs table
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS console_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                client_id INT,
                message LONGTEXT,
                level ENUM('log', 'error', 'warn') DEFAULT 'log',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
            )
        `);

        // Player data table
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS player_sessions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                client_id INT,
                player_id INT,
                player_name VARCHAR(100),
                coords_x FLOAT,
                coords_y FLOAT,
                coords_z FLOAT,
                last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
            )
        `);

        connection.release();
        logger.log('Database tables created/verified');
    } catch (err) {
        logger.error(`Table creation error: ${err.message}`);
    }
}

// ==================== AUTHENTICATION ====================
function generateToken(userId, username, role) {
    return jwt.sign(
        { id: userId, username: username, role: role },
        JWT_SECRET,
        { expiresIn: '24h' }
    );
}

function verifyToken(token) {
    try {
        return jwt.verify(token, JWT_SECRET);
    } catch (err) {
        return null;
    }
}

// Authentication middleware
function authMiddleware(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1] || req.body.token;

    if (!token) {
        return res.status(401).json({ success: false, error: 'No token provided' });
    }

    const decoded = verifyToken(token);
    if (!decoded) {
        return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    }

    req.user = decoded;
    next();
}

// FiveM API Token verification middleware
function verifyAPIToken(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1] || req.body.token;

    if (token !== API_TOKEN) {
        return res.status(401).json({ success: false, error: 'Invalid API token' });
    }

    next();
}

// ==================== REST API ROUTES ====================

// Register endpoint
app.post('/api/auth/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ success: false, error: 'Missing required fields' });
        }

        const connection = await dbPool.getConnection();
        const passwordHash = await bcrypt.hash(password, 10);

        try {
            const [result] = await connection.execute(
                'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
                [username, email, passwordHash]
            );

            const token = generateToken(result.insertId, username, 'viewer');

            res.json({
                success: true,
                message: 'User registered successfully',
                token: token,
                user: {
                    id: result.insertId,
                    username: username,
                    email: email,
                    role: 'viewer'
                }
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Registration error: ${err.message}`);
        res.status(400).json({ success: false, error: err.message });
    }
});

// Login endpoint
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ success: false, error: 'Missing credentials' });
        }

        const connection = await dbPool.getConnection();

        try {
            const [rows] = await connection.execute(
                'SELECT * FROM users WHERE username = ?',
                [username]
            );

            if (rows.length === 0) {
                return res.status(401).json({ success: false, error: 'Invalid credentials' });
            }

            const user = rows[0];
            const passwordMatch = await bcrypt.compare(password, user.password_hash);

            if (!passwordMatch) {
                return res.status(401).json({ success: false, error: 'Invalid credentials' });
            }

            // Update last login
            await connection.execute(
                'UPDATE users SET last_login = NOW() WHERE id = ?',
                [user.id]
            );

            const token = generateToken(user.id, user.username, user.role);

            res.json({
                success: true,
                token: token,
                user: {
                    id: user.id,
                    username: user.username,
                    email: user.email,
                    role: user.role
                }
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Login error: ${err.message}`);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get current user
app.get('/api/auth/me', authMiddleware, (req, res) => {
    res.json({
        success: true,
        user: req.user
    });
});

// ==================== CLIENT MANAGEMENT ====================

// Register new FiveM client
app.post('/api/clients/register', authMiddleware, async (req, res) => {
    try {
        const { name, serverName, serverHost } = req.body;
        const apiToken = require('crypto').randomBytes(32).toString('hex');

        const connection = await dbPool.getConnection();

        try {
            const [result] = await connection.execute(
                'INSERT INTO clients (name, api_token, server_name, server_host) VALUES (?, ?, ?, ?)',
                [name, apiToken, serverName, serverHost]
            );

            res.json({
                success: true,
                message: 'Client registered successfully',
                clientId: result.insertId,
                apiToken: apiToken
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Client registration error: ${err.message}`);
        res.status(400).json({ success: false, error: err.message });
    }
});

// Get all clients
app.get('/api/clients', authMiddleware, async (req, res) => {
    try {
        const connection = await dbPool.getConnection();

        try {
            const [clients] = await connection.execute(
                'SELECT id, name, server_name, server_host, status, last_heartbeat FROM clients WHERE status != ?',
                ['suspended']
            );

            res.json({
                success: true,
                clients: clients
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Get clients error: ${err.message}`);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get specific client
app.get('/api/clients/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const connection = await dbPool.getConnection();

        try {
            const [clients] = await connection.execute(
                'SELECT * FROM clients WHERE id = ?',
                [id]
            );

            if (clients.length === 0) {
                return res.status(404).json({ success: false, error: 'Client not found' });
            }

            res.json({
                success: true,
                client: clients[0]
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Get client error: ${err.message}`);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ==================== FIVEM INTEGRATION ====================

// Heartbeat endpoint from FiveM server
app.post('/api/heartbeat', verifyAPIToken, async (req, res) => {
    try {
        const { timestamp, players, systemStats, consoleLogs, token } = req.body;

        // Find client by token
        const connection = await dbPool.getConnection();

        try {
            const [clients] = await connection.execute(
                'SELECT id FROM clients WHERE api_token = ?',
                [token]
            );

            if (clients.length === 0) {
                return res.status(401).json({ success: false, error: 'Invalid API token' });
            }

            const clientId = clients[0].id;

            // Update client last heartbeat
            await connection.execute(
                'UPDATE clients SET last_heartbeat = NOW(), status = ? WHERE id = ?',
                ['active', clientId]
            );

            // Store console logs
            if (consoleLogs && consoleLogs.length > 0) {
                for (const log of consoleLogs) {
                    await connection.execute(
                        'INSERT INTO console_logs (client_id, message, level) VALUES (?, ?, ?)',
                        [clientId, log.message, log.level]
                    );
                }
            }

            // Store player data
            if (players && players.length > 0) {
                for (const player of players) {
                    await connection.execute(
                        'INSERT INTO player_sessions (client_id, player_id, player_name, coords_x, coords_y, coords_z) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE coords_x = VALUES(coords_x), coords_y = VALUES(coords_y), coords_z = VALUES(coords_z), last_updated = NOW()',
                        [clientId, player.id, player.name, player.coords?.x, player.coords?.y, player.coords?.z]
                    );
                }
            }

            // Broadcast to connected clients via Socket.io
            io.emit('server-heartbeat', {
                clientId: clientId,
                timestamp: timestamp,
                players: players,
                systemStats: systemStats
            });

            res.json({ success: true, message: 'Heartbeat received' });
        } finally {
            connection.release();
        }
    } catch (err) {
        logger.error(`Heartbeat error: ${err.message}`);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ==================== STATIC FILES ====================
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// ==================== SOCKET.IO ====================
io.on('connection', (socket) => {
    logger.log(`Client connected: ${socket.id}`);

    socket.on('disconnect', () => {
        logger.log(`Client disconnected: ${socket.id}`);
    });

    // Listen for commands from dashboard
    socket.on('execute-command', (data) => {
        const { clientId, command, token } = data;

        if (token !== API_TOKEN) {
            socket.emit('error', { message: 'Invalid token' });
            return;
        }

        logger.log(`Command execution requested: ${command} on client ${clientId}`);

        // Broadcast command to the specific FiveM client
        io.emit('execute-command', {
            clientId: clientId,
            command: command
        });

        socket.emit('command-queued', { message: 'Command queued for execution' });
    });

    // Listen for file operations
    socket.on('file-operation', (data) => {
        const { clientId, operation, params, token } = data;

        if (token !== API_TOKEN) {
            socket.emit('error', { message: 'Invalid token' });
            return;
        }

        logger.log(`File operation: ${operation} on client ${clientId}`);

        io.emit('file-operation', {
            clientId: clientId,
            operation: operation,
            params: params
        });
    });

    // Listen for resource control
    socket.on('resource-control', (data) => {
        const { clientId, action, resourceName, token } = data;

        if (token !== API_TOKEN) {
            socket.emit('error', { message: 'Invalid token' });
            return;
        }

        logger.log(`Resource control: ${action} ${resourceName} on client ${clientId}`);

        io.emit('resource-control', {
            clientId: clientId,
            action: action,
            resourceName: resourceName
        });
    });

    // Listen for database queries
    socket.on('database-query', async (data) => {
        const { clientId, action, params, token } = data;

        if (token !== API_TOKEN) {
            socket.emit('error', { message: 'Invalid token' });
            return;
        }

        logger.log(`Database query: ${action} on client ${clientId}`);

        io.emit('database-query', {
            clientId: clientId,
            action: action,
            params: params
        });
    });
});

// ==================== ERROR HANDLING ====================
app.use((err, req, res, next) => {
    logger.error(`Express error: ${err.message}`);
    res.status(500).json({ success: false, error: 'Internal server error' });
});

app.use((req, res) => {
    res.status(404).json({ success: false, error: 'Route not found' });
});

// ==================== SERVER START ====================
async function start() {
    try {
        await initializeDatabase();

        server.listen(PORT, () => {
            logger.log(`=============================================================`);
            logger.log(`FiveM Remote Management System - Dashboard Backend`);
            logger.log(`Server running on http://localhost:${PORT}`);
            logger.log(`=============================================================`);
        });
    } catch (err) {
        logger.error(`Failed to start server: ${err.message}`);
        process.exit(1);
    }
}

// Start the server
start();

// Graceful shutdown
process.on('SIGINT', async () => {
    logger.log('Shutting down gracefully...');
    if (dbPool) {
        await dbPool.end();
    }
    server.close(() => {
        logger.log('Server closed');
        process.exit(0);
    });
});

module.exports = app;
