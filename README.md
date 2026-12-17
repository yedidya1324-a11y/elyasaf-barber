# אליסף אמיר – מספרה לגברים

אתר תדמית וזימון תורים: עברית מלאה, RTL ו-Mobile-First. אין שרת ואין שלב build, רק HTML, CSS ו-JavaScript.

## איך עובדת קביעת התור
1. **בחירת שירות**: מהמחירון ("בחר שירות זה") או בתוך האשף.
2. **בחירת מועד**: הימים הקרובים וכל השעות הפתוחות לפי שעות הפעילות שבקובץ ההגדרות. שעות שכבר עברו, הפסקות וימים סגורים מסוננים אוטומטית.
3. **אישור**: שם, תוספות, הטבה (ביקור ראשון או יום הולדת) והערה, ואז:
   - **וואטסאפ** (ברירת מחדל): נפתחת הודעה מוכנה לאליסף עם כל הפרטים והמחיר. הלקוח רק לוחץ "שלח".
   - **יומן חיצוני**: אם מגדירים `bookingUrl` (Booksy / Calendly / Fresha), מופיע כפתור "קביעה ישירה ביומן". עם `primary` בוחרים איזה כפתור יהיה הראשי.
4. **מסך אחרי השליחה**: פתיחה חוזרת של הוואטסאפ, העתקת ההודעה, תזכורת ביומן (קובץ ICS או יומן גוגל) ועריכת הפרטים.

בנייד יש גם פס תחתון קבוע עם קביעת תור מהירה, וואטסאפ ו-Waze.

## עדכון פרטים, מחירים ושעות
כל ההגדרות נמצאות בקובץ אחד: **`js/config.js`**. לפני העלאה לאוויר חובה למלא את כל השורות שמסומנות ⚠️:
- `whatsapp`: מספר בפורמט בינלאומי (‎050-1234567 ← `972501234567`)
- `phone`, `address`, `city`
- `reviews`: להחליף בביקורות אמיתיות ולשנות את `reviewsAreSamples` ל-`false`
- `rating` ו-`reviewsCount`: רק נתונים אמיתיים מגוגל. כשהערך `null` התג לא מוצג.

## לקוח מוכר ("זכור אותי")
- בתור הראשון הלקוח ממלא שם ונייד, ותיבת "זכור אותי" מסומנת מראש.
- מהפעם השנייה, בראש הדף מופיעים:
  - "היי משה 👋"
  - כפתור "שוב תספורת גבר? קבע בלחיצה"
  - כרטיסיית נאמנות
- בשלב האישור מוצגת רק שורה אחת עם השם והנייד, וכפתור "שינוי".
- הפרטים נשמרים **רק במכשיר של הלקוח**, בלי סיסמה ובלי SMS. לחיצה על "לא אתה?" מנתקת.
- הכרטיסייה סופרת בקשות תור שנשלחו מהמכשיר, לכל היותר אחת ליום. ההטבה עצמה ניתנת לפי אישור של אליסף.
- **מגבלה:** אם הלקוח מחליף מכשיר או דפדפן, או לא נכנס לאתר זמן רב באייפון (Safari מוחק נתוני אתרים אחרי כשבוע בלי ביקור), צריך להזין שוב שם ונייד. כדי לשמור כרטיסייה אמינה בין מכשירים צריך שרת (למשל Supabase). זה שלב הבא אפשרי.

### רשימת לקוחות לאליסף ב-Google Sheets (לא חובה)
1. פותחים Google Sheet חדש ונותנים ללשונית את השם `לקוחות`.
2. נכנסים ל-Extensions ← Apps Script ומדביקים:
   ```js
   // שורה אחת לכל לקוח (לפי נייד): עדכון אם קיים, הוספה אם חדש
   function doPost(e) {
     const d = JSON.parse(e.postData.contents);
     const phone = String(d.phone || '').replace(/\D/g, '');
     if (!/^05\d{8}$/.test(phone) || !d.name) return ContentService.createTextOutput('bad');
     const sh = SpreadsheetApp.getActive().getSheetByName('לקוחות');
     if (sh.getLastRow() === 0) sh.appendRow(['נייד', 'שם', 'הסכמה לדיוור', 'שירות אחרון', 'תאריך', 'שעה', 'בקשות', 'עודכן', 'ביקורים מאושרים (ידני)']);
     const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => String(r[0]).replace(/\D/g, ''));
     const i = ids.indexOf(phone.replace(/^0/, '')) + 1 || ids.indexOf(phone) + 1;
     const row = ["'" + phone, d.name, d.optIn ? 'כן' : 'לא', d.service, d.date, d.time];
     if (i) { sh.getRange(i, 1, 1, 6).setValues([row]); const c = sh.getRange(i, 7); c.setValue((+c.getValue() || 0) + 1); sh.getRange(i, 8).setValue(new Date()); }
     else sh.appendRow(row.concat([1, new Date(), 0]));
     return ContentService.createTextOutput('ok');
   }
   ```
3. Deploy ← New deployment ← Web app. בהגדרות: Execute as **Me**, Who has access **Anyone**.
4. מעתיקים את הכתובת שמתקבלת אל `clientsEndpoint` בקובץ `js/config.js`.
5. מעכשיו כל לקוח מופיע בשורה אחת בגיליון, שמתעדכנת בכל בקשה. בעמודה האחרונה אליסף רושם ידנית ביקורים שהתקיימו, וזה הבסיס האמין לכרטיסייה. באתר מופיעה גם תיבת הסכמה (לא מסומנת מראש) לקבלת תזכורות והטבות. **שולחים הודעות שיווק רק למי שסימן "כן"** (חוק התקשורת – "חוק הספאם").

## מבנה
```
index.html      מבנה הדף
css/style.css   עיצוב
js/config.js    ← הגדרות לעריכה
js/app.js       לוגיקה (תורים, וואטסאפ, יומן, הדמיה, שעות חיות)
media/          לוגו, תמונות, רילס, פריימים להדמיה
```

## הרצה מקומית
```
python -m http.server 8000
```
ואז לפתוח את http://localhost:8000

## העלאה לאוויר
### GitHub Pages (חינם)
1. ב-GitHub: Settings ← Pages
2. Source: **Deploy from a branch**, Branch: `main`, תיקייה `/ (root)`, ואז Save
3. אחרי כדקה האתר זמין בכתובת `https://<user>.github.io/elyasaf-barber/`

### Vercel (חינם, עם דומיין משלך)
1. נכנסים ל-vercel.com ← Add New ← Project ← Import את הריפו
2. Framework Preset: **Other**. בלי Build Command ובלי Output Directory
3. Deploy. אפשר לחבר דומיין ב-Settings ← Domains

כל `git push` ל-`main` מעדכן את האתר אוטומטית בשתי האפשרויות.
