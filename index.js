// index.js - The All-in-One Portable CTF Server

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const readline = require('readline');

// --- CONFIGURATION ---
const SETUP_LOCK_FILE = '/opt/loglark/.setup_complete';
const APP_ROOT = __dirname;
const CURRENT_USER = execSync('logname').toString().trim();

// --- FIRST-TIME SETUP LOGIC ---

/**
 * Prompts the user for their sudo password and runs setup commands.
 * This is a dangerous pattern in production but useful for a portable CTF.
 */
async function runFirstTimeSetup() {
    console.log("\n--- FIRST-TIME SETUP REQUIRED ---");
    console.log("This script needs to create system files and a cron job.");
    console.log("It will perform the following actions with sudo privileges:");
    console.log("  - Create directories in /opt and /home");
    console.log("  - Create a secret flag.txt file owned by root");
    console.log("  - Create the target shell script for the exploit");
    console.log("  - Install a system-wide cron job");
    console.log("----------------------------------\n");

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    const password = await new Promise(resolve => {
        rl.question(`Please enter the sudo password for user '${CURRENT_USER}': `, (pass) => {
            resolve(pass);
            rl.close();
        });
    });

    if (!password) {
        console.error("Password not provided. Exiting.");
        process.exit(1);
    }
    console.log("\nAttempting to run setup commands. Please wait...");

    try {
        const commands = [
            // Create directories
            `mkdir -p /opt/loglark/scripts`,
            `mkdir -p /home/sysadmin`,
            // Create flag file
            `echo "FLAG{p0rt4bl3_ctf_w1th_s3lf_s3tup!}" | tee /home/sysadmin/flag.txt`,
            `chown root:root /home/sysadmin/flag.txt && chmod 644 /home/sysadmin/flag.txt`,
            // Create target shell script
            `bash -c 'cat > /opt/loglark/scripts/process_logs.sh' << EOF
#!/bin/bash
OUTPUT_FILE=\\$1
echo "Log analysis complete. No anomalies found." > "\\$OUTPUT_FILE"
EOF`,
            `chmod +x /opt/loglark/scripts/process_logs.sh`,
            // Create cron job (runs runner as the current user)
            `bash -c "(crontab -l 2>/dev/null | grep -v -F 'cron_runner.js' ; echo '* * * * * /usr/bin/node ${path.join(APP_ROOT, 'cron_runner.js')}') | crontab - "`,
            // Create lock file to prevent this from running again
            `touch ${SETUP_LOCK_FILE}`
        ];

        for (const cmd of commands) {
            // The -S flag tells sudo to read the password from standard input
            execSync(`echo '${password}' | sudo -S ${cmd}`);
        }
        
        console.log("\n[SUCCESS] Environment setup is complete!");
        // The script will now continue to start the server.

    } catch (error) {
        console.error("\n[FAILURE] An error occurred during setup.", error.message);
        console.error("This could be due to an incorrect password or permissions issues.");
        process.exit(1);
    }
}


// --- MAIN EXECUTION ---
(async () => {
    // Check if setup has been run before.
    if (!fs.existsSync(SETUP_LOCK_FILE)) {
        await runFirstTimeSetup();
    } else {
        console.log("Environment already set up. Starting server...");
    }

    // Now, define and start the Express server
    startServer();
})();


// --- EXPRESS SERVER LOGIC ---
function startServer() {
    const express = require('express');
    const multer = require('multer');
    const { v4: uuidv4 } = require('uuid');
    const jwt = require('jsonwebtoken');
    const bcrypt = require('bcrypt');

    const app = express();
    const PORT = 3000;
    const JWT_SECRET = 'this-is-a-super-secret-key-for-the-ctf';

    app.use(express.json());

    // Mock Database & Job Queue (same as before)
    const users = [];
    const QUEUE_FILE = path.join(__dirname, 'job_queue.json');
    if (!fs.existsSync(QUEUE_FILE)) fs.writeFileSync(QUEUE_FILE, '[]');

    function readQueue() { return JSON.parse(fs.readFileSync(QUEUE_FILE)); }
    function writeQueue(queue) { fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2)); }

    // Auth Middleware
    const authenticateJWT = (req, res, next) => {
        const authHeader = req.headers.authorization;
        if (authHeader) {
            const token = authHeader.split(' ')[1];
            jwt.verify(token, JWT_SECRET, (err, user) => {
                if (err) return res.sendStatus(403);
                req.user = user;
                next();
            });
        } else {
            res.sendStatus(401);
        }
    };

    // --- All API Routes (copied from previous response) ---
    // Auth Routes
    app.post('/api/auth/register', async (req, res) => {
        const { username, password } = req.body;
        if (!username || !password) return res.status(400).send({ message: 'Username and password are required.' });
        if (users.find(u => u.username === username)) return res.status(400).send({ message: 'User already exists.' });
        
        const hashedPassword = await bcrypt.hash(password, 10);
        users.push({ id: uuidv4(), username, password: hashedPassword });
        res.status(201).send({ message: 'User created successfully.' });
    });

    app.post('/api/auth/login', async (req, res) => {
        const { username, password } = req.body;
        const user = users.find(u => u.username === username);
        if (!user) return res.status(400).send({ message: 'Invalid credentials.' });

        const isMatch = await bcrypt.compare(password, user.password);
        if (isMatch) {
            const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '1h' });
            res.json({ token });
        } else {
            res.status(400).send({ message: 'Invalid credentials.' });
        }
    });

    // Upload Route (VULNERABLE)
    const upload = multer({ dest: path.join(__dirname, 'uploads/') });
    fs.mkdirSync(path.join(__dirname, 'uploads'), { recursive: true });
    fs.mkdirSync(path.join(__dirname, 'reports'), { recursive: true });

    app.post('/api/uploads', authenticateJWT, upload.single('log_archive'), (req, res) => {
        const userId = req.user.id;
        const reportId = uuidv4();
        const uploadedFile = req.file;

        if (!uploadedFile) return res.status(400).send({ message: "No file uploaded." });

        const extractionPath = path.join(__dirname, 'uploads', reportId);
        fs.mkdirSync(extractionPath, { recursive: true });

        try {
            execSync(`unzip -o "${uploadedFile.path}" -d "${extractionPath}"`);
            const queue = readQueue();
            queue.push({
                reportId, userId, status: 'PENDING',
                outputFile: path.join(__dirname, 'reports', `${reportId}.txt`)
            });
            writeQueue(queue);
            res.status(202).send({ message: "File queued for processing.", reportId });
        } catch (error) {
            res.status(500).send({ message: "Failed to extract archive.", error: error.message });
        } finally {
            fs.unlinkSync(uploadedFile.path);
        }
    });

    // Report Routes
    app.get('/api/reports', authenticateJWT, (req, res) => {
        const queue = readQueue();
        const userReports = queue.filter(job => job.userId === req.user.id).map(j => ({ reportId: j.reportId, status: j.status }));
        res.json(userReports);
    });

    app.get('/api/reports/:reportId', authenticateJWT, (req, res) => {
        const { reportId } = req.params;
        const queue = readQueue();
        const job = queue.find(j => j.reportId === reportId);
        if (!job || job.userId !== req.user.id) return res.status(404).send({ message: 'Report not found.' });

        if (job.status === 'PROCESSED' || job.status === 'FAILED') {
            const reportContent = fs.readFileSync(job.outputFile, 'utf-8');
            res.json({ reportId: job.reportId, status: job.status, reportData: reportContent });
        } else {
            res.json({ reportId: job.reportId, status: job.status });
        }
    });

    // --- Server Start ---
    app.listen(PORT, () => {
        console.log(`\nLogLark CTF Server is running on http://localhost:${PORT}`);
        console.log('Waiting for players...');
    });
}

// NOTE: You still need a cron_runner.js file, place it next to index.js
// The setup script configures the system cron to run it.