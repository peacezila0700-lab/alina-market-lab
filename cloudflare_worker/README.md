# Optional: ตอบปุ่ม Telegram ทันทีใน <0.5 วินาที (ฟรี Cloudflare Workers)

ปกติหากต้องการแบบไม่ต้องสมัครบัญชีเพิ่ม แนะนำใช้ [`google_apps_script/Code.gs`](../google_apps_script/README.md) (ใช้ Gmail ได้เลย)
แต่ถ้าอยากให้เร็วระดับ **<0.5 วินาที ตลอด 24 ชม.** สามารถอัป [`worker.js`](./worker.js) ขึ้น **Cloudflare Workers (ฟรี 100,000 request/วัน)** ได้ทั้งบนมือถือและคอม:

## วิธีทำบนเบราว์เซอร์มือถือ (ไม่ต้องใช้คอม)
1. สมัคร/เข้า `https://dash.cloudflare.com` → เมนู **Workers & Pages** → **Create** → **Create Worker** → **Deploy**
2. กด **Edit code** → วางโค้ดทั้งหมดจาก [`worker.js`](./worker.js) ทับลงไปแล้วกด **Deploy**
3. ไปที่แท็บ **Settings → Variables and Secrets** เพิ่ม Secret 2 ตัว:
   - `TELEGRAM_BOT_TOKEN` = Token จาก @BotFather
   - `TELEGRAM_CHAT_ID` = Chat ID ของคุณ
4. เปิดลิงก์นี้ในเบราว์เซอร์ 1 ครั้ง (เปลี่ยน `<TOKEN>` และ `<URL-WORKER>`):
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-worker>.workers.dev`

*(หมายเหตุ: เมื่อตั้ง Webhook แล้วให้ใช้ทางใดทางหนึ่งระหว่าง Webhook กับ GitHub Actions Poll — หากมี 409 conflict สคริปต์ GitHub Actions จะข้ามอย่างปลอดภัยอัตโนมัติ)*


- **(ไม่บังคับ) เปิดโหมดคุย AI ภาษาไทยด้วย Gemini:** ในหน้า Cloudflare Worker ให้ไปที่ **Settings → Variables and Secrets → Add** ชื่อ `GEMINI_API_KEY` (เลือก Type: Secret) แล้ววาง Gemini API Key ระบบจะเปิดโหมดตอบคำถามภาษาไทยอัตโนมัติ ขณะที่ปุ่มลัดและคำสั่ง `/` ยังทำงานทันที 0 token เหมือนเดิม
