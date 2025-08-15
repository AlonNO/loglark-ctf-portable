// cron_runner.js
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const QUEUE_FILE = path.join(__dirname, 'job_queue.json');

function readQueue() {
    if (!fs.existsSync(QUEUE_FILE)) return [];
    return JSON.parse(fs.readFileSync(QUEUE_FILE));
}

function writeQueue(queue) {
    fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2));
}

function run() {
    const queue = readQueue();
    const job = queue.find(j => j.status === 'PENDING');

    if (job) {
        try {
            execSync(`/opt/loglark/scripts/process_logs.sh ${job.outputFile}`);
            job.status = 'PROCESSED';
        } catch (error) {
            job.status = 'FAILED';
            fs.writeFileSync(job.outputFile, 'Processing failed.');
        }
        writeQueue(queue);
    }
}

run();