-- FiveM Remote Management System - Initial Database Setup
-- Run this SQL script to initialize the dashboard database with required tables

-- Create database if it doesn't exist
CREATE DATABASE IF NOT EXISTS fivem_dashboard;
USE fivem_dashboard;

-- ==================== USERS TABLE ====================
-- Stores dashboard user accounts with roles
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'moderator', 'viewer') DEFAULT 'viewer',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    is_active BOOLEAN DEFAULT TRUE,
    
    INDEX idx_username (username),
    INDEX idx_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== CLIENTS TABLE ====================
-- Stores connected FiveM servers
CREATE TABLE IF NOT EXISTS clients (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    api_token VARCHAR(255) UNIQUE NOT NULL,
    server_name VARCHAR(100),
    server_host VARCHAR(100),
    status ENUM('active', 'inactive', 'suspended') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_heartbeat TIMESTAMP NULL,
    
    INDEX idx_api_token (api_token),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== CONSOLE LOGS TABLE ====================
-- Stores console logs from FiveM servers
CREATE TABLE IF NOT EXISTS console_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT,
    message LONGTEXT,
    level ENUM('log', 'error', 'warn') DEFAULT 'log',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    INDEX idx_client_created (client_id, created_at),
    INDEX idx_level (level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== PLAYER SESSIONS TABLE ====================
-- Stores real-time player location and status data
CREATE TABLE IF NOT EXISTS player_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT,
    player_id INT,
    player_name VARCHAR(100),
    coords_x FLOAT,
    coords_y FLOAT,
    coords_z FLOAT,
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    UNIQUE KEY unique_player_session (client_id, player_id),
    INDEX idx_client_updated (client_id, last_updated)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== SESSION HISTORY TABLE ====================
-- Stores historical server and player data
CREATE TABLE IF NOT EXISTS session_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT,
    player_count INT,
    system_uptime INT,
    memory_usage INT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    INDEX idx_client_timestamp (client_id, timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== API AUDIT LOG ====================
-- Logs all API requests for security and debugging
CREATE TABLE IF NOT EXISTS api_audit_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    client_id INT NULL,
    action VARCHAR(100),
    endpoint VARCHAR(255),
    method VARCHAR(10),
    status_code INT,
    ip_address VARCHAR(45),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
    INDEX idx_user_timestamp (user_id, timestamp),
    INDEX idx_client_timestamp (client_id, timestamp),
    INDEX idx_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== INSERT DEFAULT ADMIN USER ====================
-- Password is hashed bcrypt of "admin123" - CHANGE IN PRODUCTION
INSERT IGNORE INTO users (username, email, password_hash, role) VALUES (
    'admin',
    'admin@fivem.local',
    '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcg7b3XeKeUxWDedu4IkaLY7iye',
    'admin'
);

-- Default demo user
INSERT IGNORE INTO users (username, email, password_hash, role) VALUES (
    'demo',
    'demo@fivem.local',
    '$2a$10$r9h6cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUe',
    'viewer'
);

-- ==================== CREATE INDEXES FOR PERFORMANCE ====================
ALTER TABLE console_logs ADD INDEX idx_created_at (created_at);
ALTER TABLE player_sessions ADD INDEX idx_player_id (player_id);
ALTER TABLE session_history ADD INDEX idx_timestamp (timestamp);

-- ==================== VIEWS FOR ANALYTICS ====================
-- Get server status overview
CREATE OR REPLACE VIEW v_server_status AS
SELECT 
    c.id,
    c.name,
    c.server_name,
    c.status,
    c.last_heartbeat,
    COUNT(DISTINCT ps.player_id) AS active_players,
    COUNT(DISTINCT cl.id) AS total_logs
FROM clients c
LEFT JOIN player_sessions ps ON c.id = ps.client_id
LEFT JOIN console_logs cl ON c.id = cl.client_id
GROUP BY c.id, c.name, c.server_name, c.status, c.last_heartbeat;

-- Get recent console errors
CREATE OR REPLACE VIEW v_recent_errors AS
SELECT 
    c.name AS server_name,
    cl.message,
    cl.created_at
FROM console_logs cl
JOIN clients c ON cl.client_id = c.id
WHERE cl.level IN ('error', 'warn')
ORDER BY cl.created_at DESC
LIMIT 100;

-- ==================== PERMISSIONS ====================
-- Create a limited database user for the application (optional but recommended)
-- Uncomment and modify the following lines:
/*
CREATE USER 'fivem_app'@'localhost' IDENTIFIED BY 'secure_password_here';
GRANT SELECT, INSERT, UPDATE, DELETE ON fivem_dashboard.* TO 'fivem_app'@'localhost';
GRANT CREATE TEMPORARY TABLES ON fivem_dashboard.* TO 'fivem_app'@'localhost';
FLUSH PRIVILEGES;
*/

-- ==================== AUTO-CLEANUP JOBS ====================
-- Optional: Set up event to clean old console logs (runs daily)
/*
CREATE EVENT IF NOT EXISTS cleanup_old_logs
ON SCHEDULE EVERY 1 DAY
DO
  DELETE FROM console_logs 
  WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY);

CREATE EVENT IF NOT EXISTS cleanup_old_sessions
ON SCHEDULE EVERY 1 DAY
DO
  DELETE FROM session_history 
  WHERE timestamp < DATE_SUB(NOW(), INTERVAL 7 DAY);
*/

-- ==================== VERIFICATION ====================
-- Show all created tables
SELECT table_name FROM information_schema.tables WHERE table_schema = 'fivem_dashboard';

-- Show all views
SELECT table_name FROM information_schema.views WHERE table_schema = 'fivem_dashboard';

-- ==================== NOTES ====================
-- 1. Change default user passwords immediately in production
-- 2. Generate new JWT_SECRET and API tokens
-- 3. Set up backups for this database
-- 4. Monitor console_logs table size and consider archiving old data
-- 5. Review api_audit_log regularly for security monitoring
