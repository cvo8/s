#!/bin/bash

# FiveM Remote Management System - Deployment Script
# This script helps deploy the system to production

set -e

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║  FiveM Remote Management System - Deployment Script           ║"
echo "║  Version 1.0.0                                               ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# Color codes
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Check prerequisites
echo -e "${BLUE}[*] Checking prerequisites...${NC}"

# Check Node.js
if ! command -v node &> /dev/null; then
    echo -e "${RED}[!] Node.js is not installed. Please install Node.js v14+${NC}"
    exit 1
fi
echo -e "${GREEN}[+] Node.js $(node -v) found${NC}"

# Check npm
if ! command -v npm &> /dev/null; then
    echo -e "${RED}[!] npm is not installed${NC}"
    exit 1
fi
echo -e "${GREEN}[+] npm $(npm -v) found${NC}"

# Check MySQL
if ! command -v mysql &> /dev/null; then
    echo -e "${YELLOW}[!] MySQL client not found. Make sure MySQL server is accessible${NC}"
else
    echo -e "${GREEN}[+] MySQL client found${NC}"
fi

echo ""
echo -e "${BLUE}[*] Starting deployment process...${NC}"

# Navigate to backend directory
cd website/backend

# Install dependencies
echo -e "${BLUE}[*] Installing Node.js dependencies...${NC}"
npm install --production

# Check if .env exists
if [ ! -f .env ]; then
    echo -e "${YELLOW}[!] .env file not found. Creating from .env.example...${NC}"
    cp .env.example .env
    echo -e "${YELLOW}[!] Please edit .env with your configuration${NC}"
    echo -e "${YELLOW}[!] Required changes:${NC}"
    echo "    - REMOTE_MANAGER_TOKEN"
    echo "    - JWT_SECRET"
    echo "    - DB_PASSWORD"
    exit 1
fi

# Check if .env has been configured
if grep -q "change_this" .env || grep -q "your_" .env; then
    echo -e "${RED}[!] .env file not properly configured${NC}"
    exit 1
fi

echo -e "${GREEN}[+] Dependencies installed${NC}"

# Create necessary directories
echo -e "${BLUE}[*] Creating necessary directories...${NC}"
mkdir -p logs
mkdir -p temp

echo -e "${GREEN}[+] Directories created${NC}"

# Optional: Install PM2 globally for production
echo ""
echo -e "${BLUE}[?] Would you like to install PM2 for production process management? (y/n)${NC}"
read -r install_pm2

if [ "$install_pm2" = "y" ] || [ "$install_pm2" = "Y" ]; then
    echo -e "${BLUE}[*] Installing PM2 globally...${NC}"
    npm install -g pm2
    
    # Create PM2 ecosystem file
    cat > ecosystem.config.js << 'EOF'
module.exports = {
  apps: [
    {
      name: 'fivem-dashboard',
      script: './server.js',
      instances: 1,
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production'
      },
      error_file: './logs/error.log',
      out_file: './logs/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      watch: false,
      ignore_watch: ['node_modules', 'logs'],
      max_memory_restart: '500M',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '30s'
    }
  ]
};
EOF
    
    echo -e "${GREEN}[+] PM2 ecosystem.config.js created${NC}"
    echo -e "${YELLOW}[!] To start with PM2: pm2 start ecosystem.config.js${NC}"
fi

echo ""
echo -e "${GREEN}╔════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║           Deployment Ready!                                    ║${NC}"
echo -e "${GREEN}╚════════════════════════════════════════════════════════════════╝${NC}"

echo ""
echo -e "${BLUE}[✓] Next steps:${NC}"
echo ""
echo "1. Verify .env configuration:"
echo "   nano .env"
echo ""
echo "2. Initialize database (if not done):"
echo "   mysql -u root -p < setup.sql"
echo ""
echo "3. Start the server:"
echo ""
echo "   Option A - Direct execution:"
echo "   npm start"
echo ""
echo "   Option B - Using PM2 (if installed):"
echo "   pm2 start ecosystem.config.js"
echo "   pm2 save"
echo "   pm2 startup"
echo ""
echo "4. Access dashboard:"
echo "   http://localhost:3000/login.html"
echo ""
echo "5. Configure FiveM server component:"
echo "   - Edit fivem/remote_manager.js CONFIG section"
echo "   - Copy to FiveM resources directory"
echo "   - Restart FiveM server"
echo ""
echo -e "${BLUE}[!] Documentation: ${NC}../README.md"
echo -e "${BLUE}[!] Quick Start: ${NC}../QUICKSTART.md"
echo ""
