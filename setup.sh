#!/bin/bash

echo "--- LogLark CTF Environment Setup ---"

# --- Step 1: Create required users and directories ---
echo "[+] Creating users and directories..."
sudo mkdir -p /opt/loglark/scripts
sudo mkdir -p /home/sysadmin
# Create a dedicated user for the app to run under (best practice)
if id "appuser" &>/dev/null; then
    echo "    User 'appuser' already exists. Skipping."
else
    sudo adduser --system --group --no-create-home appuser
    echo "    Created user 'appuser'."
fi
echo "[+] Done."

# --- Step 2: Create the secret flag file ---
echo "[+] Creating the secret flag..."
echo "FLAG{z1p_tr4v3rs4l_4nd_cr0n_h1j4ck1ng_ftw!}" | sudo tee /home/sysadmin/flag.txt > /dev/null
# Set permissions so only root can read it initially
sudo chown root:root /home/sysadmin/flag.txt
sudo chmod 644 /home/sysadmin/flag.txt
echo "[+] Done."

# --- Step 3: Create the legitimate cron script (the target) ---
echo "[+] Creating the target cron script..."
sudo bash -c 'cat > /opt/loglark/scripts/process_logs.sh' << EOF
#!/bin/bash
# Legitimate script: It simulates log analysis.
# The player will overwrite this file with their symlink.
OUTPUT_FILE=\$1
echo "Log analysis complete. No anomalies found." > "\$OUTPUT_FILE"
EOF
sudo chmod +x /opt/loglark/scripts/process_logs.sh
echo "[+] Done."

# --- Step 4: Create the cron job ---
echo "[+] Setting up the system cron job..."
# This runs the runner script as the 'appuser' every minute
CRON_JOB="* * * * * sudo -u appuser /usr/bin/node /home/$(logname)/loglark-ctf/cron_runner.js"
(sudo crontab -l 2>/dev/null | grep -v -F "/home/$(logname)/loglark-ctf/cron_runner.js" ; echo "$CRON_JOB") | sudo crontab -
echo "[+] Cron job installed."

# --- Step 5: Create directories for the Node app ---
echo "[+] Creating application directories..."
mkdir -p ./uploads
mkdir -p ./reports
# Change ownership to the user who will run the Node.js app
sudo chown -R $(logname):$(logname) .
echo "[+] Done."

echo "--- Setup Complete! ---"
echo "You can now run 'npm install' and then 'node index.js'."