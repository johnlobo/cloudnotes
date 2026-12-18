#!/usr/bin/env bash
# One-time bootstrap, run on the VPS as ubuntu. Contains only a public SSH key.
set -euo pipefail
if [ "$(id -un)" != ubuntu ]; then
    echo 'Run this script as the deployment user ubuntu (not root).'
    exit 1
fi
notes_ssh_dir="$HOME/.ssh"
mkdir -p "$notes_ssh_dir"
chmod 700 "$notes_ssh_dir"
touch "$notes_ssh_dir/authorized_keys"
chmod 600 "$notes_ssh_dir/authorized_keys"
public_key='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDYV8Os2ImAPzJph9Gl6mGIdY8B4NWJeFWaaL2VofqZs notes-ci'
if ! grep -Fq "$public_key" "$notes_ssh_dir/authorized_keys"; then
    printf '\nrestrict %s\n' "$public_key" >> "$notes_ssh_dir/authorized_keys"
fi
echo 'Notes deployment key authorized; existing keys preserved.'
