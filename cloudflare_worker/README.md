# Optional: ตอบปุ่ม Telegram ทันทีใน <0.5 วินาที (ฟรี Cloudflare Workers)

ปกติบอทของ ALINA ทำงานบน GitHub Actions ฟรี 100% (เปิดฟังแบบต่อเนื่องรอบละ 4 นาที ทุก ๆ ~5 นาที)
แต่ถ้าต้องการให้แตะปุ่มแล้วเด้งตอบทันทีใน **<0.5 วินาที ตลอด 24 ชม.** สามารถอัปไฟล์ `worker.js` นี้ขึ้น Cloudflare Workers ฟรีได้ใน 3 ขั้นตอน:

1. สมัคร/ติดตั้ง `wrangler`: `npm i -g wrangler && wrangler login`
2. ใส่ Token & Chat ID เป็น Secret:
   ```bash
   wrangler secret put TELEGRAM_BOT_TOKEN
   wrangler secret put TELEGRAM_CHAT_ID
   ```
3. Deploy แล้วผูก Webhook:
   ```bash
   wrangler deploy
   curl "https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-worker>.workers.dev"
   ```
*(หมายเหตุ: ถ้าผูก Webhook บน Cloudflare แล้ว Telegram จะไม่ให้ใช้ `getUpdates` ซ้อนกับ GitHub Actions ในเวลาเดียวกัน ให้เลือกใช้โหมดใดโหมดหนึ่ง)*
