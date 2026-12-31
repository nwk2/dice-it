# dice-it

A live party board game for a bride's last night out. Everyone plays from their own phone, or passes one phone around.

- `public/` is the website the phones load. The square types, all the cards and the board shapes are in `public/cards.js`.
- `public/game.js` holds the rules, shared by the server and one-phone games (`public/local.js`). `src/index.js` is the Worker, plus one Durable Object per game room.

## Run it

    npm install
    npm run dev       # http://localhost:8787
    npm test

## Cloudflare

`npm run deploy` publishes it. `wrangler.jsonc` declares everything it needs:

- a Worker with static assets from `public/`
- a Durable Object binding `ROOMS` to the class `Room`, created through `new_sqlite_classes` (the kind the free plan allows)

Showing a one-phone game on a TV uses the same Durable Object as a relay.

There are no secrets, databases or other bindings. Rooms delete themselves 48 hours after the last connection.

## Credits

Londrina Solid and Patrick Hand (SIL Open Font License). QR codes by qrcode-generator (MIT).
