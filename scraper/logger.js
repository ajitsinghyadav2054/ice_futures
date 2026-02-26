/**
 * logger.js — Shared Winston logger instance
 *
 * Logs to:
 *  1. Console  (colourised, human-readable)
 *  2. logs/scraper.log  (JSON, machine-readable)
 */

'use strict';

const winston = require('winston');
const path = require('path');
const fs = require('fs');

// Ensure the logs directory exists
const logsDir = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

const { combine, timestamp, printf, colorize, errors } = winston.format;

// Pretty console format
const consoleFormat = printf(({ level, message, timestamp: ts, stack }) => {
    return `${ts}  ${level.padEnd(7)}  ${stack || message}`;
});

const logger = winston.createLogger({
    level: 'info',
    format: combine(errors({ stack: true }), timestamp({ format: 'YYYY-MM-DD HH:mm:ss' })),
    transports: [
        // Coloured console output
        new winston.transports.Console({
            format: combine(
                colorize({ all: true }),
                timestamp({ format: 'HH:mm:ss' }),
                consoleFormat
            ),
        }),
        // Persistent log file (JSON)
        new winston.transports.File({
            filename: path.join(logsDir, 'scraper.log'),
            format: combine(timestamp(), winston.format.json()),
            maxsize: 5 * 1024 * 1024,   // 5 MB
            maxFiles: 3,                  // keep last 3 rotated files
        }),
    ],
});

module.exports = logger;
