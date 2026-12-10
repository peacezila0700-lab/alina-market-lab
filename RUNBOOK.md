# ALINA Market Lab — คู่มือระบบอัตโนมัติ 24/7 (App-Only Mode)

ระบบทำงานอัตโนมัติ 100% บน **GitHub Actions + GitHub Pages** โดย **ไม่ต้องตั้ง Telegram, ไม่ต้องตั้ง Cloudflare Worker, และไม่ต้องใส่ API Key เพิ่ม**

## 1. ตารางการทำงานอัตโนมัติ (GitHub Actions)
- **ทุกชั่วโมง (`hourly_pulse.yml`)**: อัปเดตราคา H1, บอท 50 ตัว, 10 กลุ่มบอท, วิเคราะห์สาเหตุราคา (No-AI 4-Quadrant), ปฏิทินข่าว, และ Deploy เว็บแอปขึ้น GitHub Pages
- **ทุกวัน จ.-ศ. (`daily_pipeline.yml`)**: อัปเดต Macro, Quant Alpha, Screener และบันทึกประวัติ Time-Machine รายวัน
- **เสาร์-อาทิตย์ (`crypto_weekend_watcher.yml`)**: ติดตามตลาดคริปโต 24/7
- **ทุกวันอาทิตย์ (`weekly_benchmark.yml` + `weekly_smoke_test.yml`)**: ทดสอบความสมบูรณ์ไฟล์ JSON, พอร์ต 50 บอท/10 กลุ่ม และสำรองข้อมูลอัตโนมัติ
- **กัน Cron หยุดเอง (`keepalive.yml`)**: ต่ออายุ GitHub Actions อัตโนมัติทุก 50 วัน

## 2. การกู้คืนข้อมูลฉุกเฉิน (กรณีข้อมูลพอร์ตเสียหาย)
ระบบสำรองพอร์ตไว้ 3 ชั้นใน GitHub Release `live-state-v1` (ล่าสุด, รอบก่อนหน้า `.prev`, รายวัน, รายสัปดาห์):
1. เข้า GitHub → `Actions` → `ALINA Hourly H1 Pulse (App-Only 24/7)` → กด **Run workflow**
2. หากต้องการย้อนกลับไปรอบก่อนหน้า ให้รัน `python3 scripts/live_state_sync.py pull --from-prev`

## 3. การเช็กสถานะบนเว็บแอป
- เปิดหน้าแอปบนมือถือได้เลย — ถ้าข้อมูลหลังบ้านหยุดอัปเดตเกิน 3 ชม. หรือมีโมดูลขัดข้อง (สถานะ `RED`) แถบแจ้งเตือนสีแดงจะแสดงบนหน้าแรกของแอปทันที
- GitHub จะส่งอีเมลแจ้งเตือนอัตโนมัติไปที่บัญชีเจ้าของ Repo หาก Workflow หลักล้มเหลว
