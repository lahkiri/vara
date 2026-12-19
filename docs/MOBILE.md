# VARA on your phone

**English** · [العربية](ar/MOBILE.md)

VARA Mobile lets you follow and steer the agent running on your own computer or server from an Android phone: see sessions live, send messages, answer approvals and questions, and get notified when the agent needs you. The agent, your files and your model keys stay on the computer. The phone holds only its own device key.

## 1. Pair your phone (once)

Pairing needs the phone and the computer **on the same network** for this first step.

1. Start the host so the phone can reach it:
   ```bash
   vara ui --lan        # or: vara serve --lan
   ```
2. Show the pairing code, either:
   - in the browser: **Settings → Devices → Show pairing code**, or
   - in the terminal: `vara devices pair`
3. In the VARA app: **Pair a computer → Scan** (or type the address, the code and the host key by hand).
4. The app shows the host key it reached. It must match the one on your computer screen.
5. Accept the phone on the computer (the browser page or the terminal asks). Accept only a device you hold.

The code is 10 characters, works once, and expires after 10 minutes. Five wrong codes burn every open code.

## 2. Use it from anywhere

Once paired, the phone also works through the host's public link (`vara ui --share`, or your own tunnel/domain): the app tries the local address first, then the public one.

- The **owner token never works through the public link.** Only paired devices (and invited guests) do.
- Pairing itself is refused through the public link.

## 3. Lost phone: sign it out

```bash
vara devices                 # list paired devices and this host's key fingerprint
vara devices revoke d_…      # its token stops working now; open streams are cut
```

Or **Settings → Devices → Sign out** from any of your devices.

## 4. What is stored where

| Where | What |
| --- | --- |
| Phone (Android Keystore) | The device's private key. It cannot be exported, not even by the app. |
| Computer, `~/.vara/host/paired.json` (mode 600) | Each device's name and **public** key; pairing codes as hashes only. |
| Computer, `~/.vara/host/host-identity.pem` (mode 600) | The host's own private key, used to prove to a phone that it reached the right computer. |
| Computer, memory only | Device session tokens (one hour), as hashes. A host restart signs devices in again automatically. |

## 5. How pairing and sign-in are checked

**Pairing.** The phone sends the code, its name, its public key and a random nonce. The host signs `vara-host-pair\n<nonce>\n<code>\n<fingerprint of the key it received>` with its P-256 key. The phone checks three things: the host key's fingerprint matches the QR, the signature verifies, and the signed fingerprint is that of *its own* key. A machine in between that swapped in its own key fails the last check.

**Sign-in.**

1. The phone asks for a challenge (`POST /api/device/challenge`, valid 60 seconds, usable once).
2. It signs `vara-device-auth\n<device id>\n<challenge>` with its key and trades it for a one-hour token (`POST /api/device/session`).
3. Every request and every live stream carries that token; streams re-check it every 5 seconds.

## 6. Limits (stated plainly)

- **`vara serve --public` puts the server's public IP in the QR, over plain HTTP.** Pairing stays protected by the host-key check, but prefer a tunnel or your own HTTPS domain on a public server.
- **On the same Wi-Fi the traffic is plain HTTP.** Pairing is protected by the host-key check, but message contents on the LAN are not encrypted. Use the public link (HTTPS through your tunnel) on networks you do not trust.
- **A quick Cloudflare tunnel changes its address each time it restarts.** The app keeps the local address and asks you to update the public one; a named tunnel or your own domain avoids this.
- At most 10 paired devices per host.
- Pairing must start on the computer; a paired phone cannot pair another device.

## 7. API (for other clients)

| Route | Who | What |
| --- | --- | --- |
| `POST /api/pair/start` | owner, on the host, not via the public link | a code, the host-key fingerprint, the address and a `vara://pair?…` link |
| `POST /api/pair/complete` | anyone with the code, not via the public link | `{code, name, publicKey (SPKI DER base64), nonce}` → `{requestId, poll, hostKey, hostSignature, fingerprint}` |
| `GET /api/pair/status?r=&p=` | the device | `waiting`, `accepted` (with `deviceId`), `rejected` or `unknown` |
| `GET /api/pair/pending` · `POST /api/pair/:id/accept\|reject` | owner | decide |
| `POST /api/device/challenge` · `POST /api/device/session` | the device | sign in |
| `GET /api/devices` · `DELETE /api/devices/:id` | owner (any of their devices) | list, sign out |
| `GET /api/host` | anyone signed in | `{app, version, protocolVersion, capabilities}`; the owner also gets the machine name and host-key fingerprint |
| `GET /api/inbox/events` | owner (any of their devices) | one SSE stream for every session: `pending` (what waits now), then `item`s: approval requests and answers, questions and answers, run states worth a notification |
| `GET /api/approvals` | owner | every approval and question waiting in a running session |
| `GET /api/sessions/:id/events` | whoever can read the session | the live session; `Last-Event-ID` / `?since=` resumes from the log |

**Retries are safe.** `POST /api/sessions` and `POST /api/sessions/:id/messages` accept a `clientMsgId` (8-64 letters, digits, `-`, `_`). The same id again returns the first result instead of a second session or message (kept 10 minutes in memory; a message is also found in the session log after a host restart). Answering an approval again with the same answer is accepted; the opposite answer gets `409 already approved by …`.

