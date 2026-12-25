# CampusPulse: live setup
1. supabase.com par free project banayein. SQL Editor mein `schema.sql` paste karke Run.
2. Authentication > Sign In / Providers > Email: "Confirm email" OFF karein (zaroori, warna login nahi hoga).
3. Project Settings > API: URL aur anon/publishable key `config.js` mein daalein.
4. Folder GitHub par push karein, Settings > Pages > main, / (root).
5. App mein apni ID se Register karein, phir SQL Editor mein (apni ID CAPITAL mein):
   `update profiles set role='Admin', status='approved' where login='YOURID';`
6. Test: Student, Supervisor, Worker ke 3 account banakar ek complaint poori chalayein.

QR code: har room ke liye link `https://<aapki-site>/?loc=Block%20A%20Room%2012` ka QR print karein.
Password bhool gaye: Supabase dashboard se reset karein (SQL se ya user delete karke dobara register).
ID card private storage mein rehta hai aur approve/block hote hi delete hota hai. College se likhit permission lein.
