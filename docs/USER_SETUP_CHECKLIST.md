# คู่มือสิ่งที่เจ้าของโปรเจกต์ต้องทำเอง (User Setup Checklist)

ส่วนที่ระบบอัตโนมัติใน GitHub Actions และโค้ดทั้งหมดตั้งค่าเสร็จเรียบร้อยแล้ว ยกเว้น **6 รายการด้านล่างนี้** ที่ต้องอาศัยสิทธิ์/บัญชีของคุณโดยตรง:

---

## 1. [สำคัญสุด] รีเซ็ต Token บอท Telegram (`@BotFather`)
เนื่องจากเคยมี Bot Token ถูกพิมพ์ลงในประวัติแชต ก่อนใช้งานระยะยาวควรเปลี่ยน Token ใหม่ทันที:
1. เปิด Telegram ค้นหา `@BotFather` แล้วพิมพ์ `/revoke` → เลือกบอท `@Mt5richpeacebot`
2. นำ Token ใหม่ที่ได้ไปอัปเดตใน GitHub Repo:
   **Settings → Secrets and variables → Actions → Repository secrets → แก้ไข `TELEGRAM_BOT_TOKEN`**

---

## 2. [ถ้าต้องการใช้พื้นที่ 5TB] ผูก Google Drive เข้ากับ Backup อัตโนมัติ (`RCLONE_CONF_B64`)
ระบบเตรียมสคริปต์ [`scripts/backup_gdrive.py`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/scripts/backup_gdrive.py) และ Workflow ไว้พร้อมแล้ว:
1. ติดตั้ง `rclone` บนเครื่อง PC หรือมือถือ (หรือ Termux) แล้วรัน `rclone config` สร้าง remote ชื่อ **`gdrive`** (เลือก `drive`, ล็อกอิน Google Account 5TB ของคุณ)
2. เข้ารหัสไฟล์ config เป็น Base64 บรรทัดเดียว:
   - Linux/macOS/Termux: `base64 -w0 ~/.config/rclone/rclone.conf`
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:APPDATA\rclone\rclone.conf"))`
3. นำข้อความ Base64 ไปสร้าง Secret ใน GitHub ชื่อ **`RCLONE_CONF_B64`** (ที่เดียวกับข้อ 1)
   *เมื่อใส่แล้ว GitHub Actions จะสำรองไฟล์ Journal + Risk Radar รายวัน และ Full Archive รายสัปดาห์ขึ้น `gdrive:ALINA_Market_Lab/snapshots` ให้อัตโนมัติ*

*(หมายเหตุ: ถ้าต้องการให้ตัวผู้ช่วย Antigravity เข้าถึง Google Drive ในแชตโดยตรงด้วย ให้กดปุ่มเชื่อมต่อปลั๊กอิน Google Drive ในหน้าสนทนาได้เช่นกัน)*

---

## 3. ส่งโค้ดอินดิเคเตอร์ของคนอื่น + ไฟล์เทียบ (ถ้ามี) มาให้ระบบจับผิด
- **วิธีง่ายที่สุด:** ก๊อปโค้ด **TradingView Pine Script** หรือ **MT4/MT5 MQL4/MQL5** มาวางในแชตนี้ได้เลย ระบบจะแปลงเป็น Python แล้วรันสคริปต์ [`scripts/import_indicator_check.py`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/scripts/import_indicator_check.py) จับผิด 6 ด่านให้ (ดูว่ารีเพนท์/แอบดูอนาคตหรือไม่)
- **ถ้าต้องการเช็กด่าน G3 (ความตรงแท่งต่อแท่งกับกราฟต้นฉบับ):** ใน TradingView กดเมนูมุมบนขวา `Export chart data...` (เลือกเวลา UTC) เซฟเป็น CSV แล้วส่งเข้ามาเทียบได้

---

## 4. (ทางเลือก) ใส่ Free AI Key ถ้าต้องการถามคำถามภาษาไทยอิสระใน Telegram
- ปัจจุบันบอททำงานในโหมด **0 บาท** ตอบคำสั่งหลักครบ 10 คำสั่ง (`/help`, `/ind`, `/consensus`, `/scorecard`, `/paper`, `/leaderboard`, `/risk`, `/health`, `/status`, `/levels`) **โดยไม่ต้องใช้ AI Key ใด ๆ**
- แต่ถ้าอยากพิมพ์ถามคำถามอิสระภาษาไทยบน `@Mt5richpeacebot` เพิ่มเติม ให้สร้าง Key ฟรีจาก Groq (`console.groq.com`) หรือ Gemini (`aistudio.google.com`) แล้วใส่ใน GitHub Secrets ชื่อ `GROQ_API_KEY` หรือ `GEMINI_API_KEY`

---

## 5. (ทางเลือก) Export Spread / Commission จริงจากบัญชี Demo MT5 ของคุณ
- ตอนนี้ระบบใช้ค่าประมาณการสมจริงแยกตามคลาสสินทรัพย์ (หุ้น/คริปโต/FX/ทอง) ใน [`backtest.py`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/alina_indicator_harness/backtest.py)
- ถ้าอยากทดสอบด้วยค่า Spread + Swap + Commission จริงของโบรกเกอร์ที่คุณใช้อยู่ ให้นำไฟล์ History จาก MT5 Demo มาส่งเทียบได้

---

## 6. กฎความปลอดภัย (Phase C Kill Point)
- ระบบ **ALINA Risk Governor** ใน [`AlinaRiskGovernor.mq5`](file:///home/antigravity/peacezila0700-lab/alina-market-lab/ea/AlinaRiskGovernor.mq5) ยังคงถูกล็อกอยู่ที่ `MODE_PAPER` / `SIG_NONE`
- คำเตือนและสัญญาณทุกตัวจากบอทใช้เพื่อ **Paper Tracking / วิจัยจับผิดสถิติเท่านั้น** — อย่าเพิ่งนำไปผูกเงินจริงจนกว่าจะมีอินดิเคเตอร์ที่ผ่านเกณฑ์ OOS + DSR + Walk-Forward + Forward Self-Audit ต่อเนื่องอย่างแท้จริง
