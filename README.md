# Mantra FX local studio

Use Node.js 22.13 or newer with built-in SQLite. Double-click `Start.cmd` or run `npm ci` and `npm start`. Open `http://127.0.0.1:3080` (or set `PORT` to use another local port) and keep the terminal open. `Ctrl+C` stops the site. To preview on other devices over the same Wi-Fi/LAN, use `Start-LAN.cmd` or `npm run lan`.

Use **Admin** in the footer. On first start a random local password is written to `data/admin-password.txt`. Keep it private. Click **Save changes** after editing; closing without saving discards draft edits and keeps the saved site intact. Removed media files no longer referenced after saving are cleaned up from `data/media/`. Back up the entire `data` folder while the server is stopped — it contains private enquiries, credentials, SQLite, and uploaded media. Never publish it.

Replace the five demo studies with real projects in **Work & showreel**. You can edit each project's title, description, service category, order, and optional before-grade image/video. Use JPEG, PNG, WebP, MP4, or WebM up to 150 MB. Reviews remain hidden while the review field is empty. Verify the address and contact details before launch.

No external database, analytics, or hosted services are used. Mail stays off unless you deliberately create `smtp.json` beside `server.js` with `host`, `port` (number), `user`, `pass`, `from`, and `to`. This enables outbound notifications and acknowledgements for new quotes. Keep credentials private. Delivery has not been tested.

Local preview only. Keep the server on loopback. Before hosting, review authentication, media validation, spam prevention, privacy, storage, and backups. Choose hosting and verify email separately.
