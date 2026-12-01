# Discord Bot

## التشغيل

1. `pip install -r requirements.txt`
2. انسخ ملف `apikeys.json` مالتك لنفس مكان `main.py` (أو انسخ `apikeys.example.json` وسمّيه `apikeys.json` وحط التوكن).
3. `python main.py`

## الهيكل

```
main.py              <- يشغّل البوت بس
data.json            <- owners / admins
en.txt               <- قائمة الكلمات (core/words.py)
core/                <- الاشياء المشتركة
    bot.py           <- ينشئ البوت ويحمّل كل ملفات commands/ و events/ تلقائي
    config.py        <- الـ IDs والتوكن
    storage.py       <- data و admins و save_data()
    permissions.py   <- ديكوريترز الصلاحيات
    restart.py       <- منطق الريستارت
commands/            <- كل كوماند بملف لحاله
events/              <- كل event بملف لحاله
```

## اضافة كوماند جديد

1. انسخ `commands/_template_prefix.py` (كوماند بـ `!`) او `commands/_template_slash.py` (كوماند بـ `/`).
2. سمّي الملف الجديد اسم الكوماند، مثلا `hello.py` (لا تخلي الاسم يبدأ بـ `_`).
3. غيّر الكود داخل الملف.
4. اعمل ريستارت للبوت. ما تحتاج تعدّل اي ملف ثاني، البوت يحمّله لحاله.

## اضافة event جديد

1. انسخ `events/_template.py` وسمّيه على اسم الـ event، مثلا `on_member_remove.py`.
2. غيّر اسم الـ event في `bot.add_listener(...)` والكود.
3. ريستارت.

## الصلاحيات

حط الديكوريتر **تحت** سطر `@commands.command()` او `@app_commands.command()`:

| الديكوريتر | مين يقدر يستخدم الكوماند |
|---|---|
| `@prefix_owner()` / `@slash_owner()` | الاونرز بس |
| `@prefix_admin()` / `@slash_admin()` | كل الادمنز (low/mid/high) والاونرز |

```python
from core.permissions import prefix_admin
```

لو تريد رسالة مخصصة: `@prefix_admin("رسالتك")`

## استخدام data و admins

```python
from core.storage import data, admins, save_data

data["owners"]        # قايمة الاونرز
admins                # كل الادمنز + الاونرز
data["something"] = 1
save_data()           # يحفظ data.json ويحدّث admins
```

لا تسوي `data = load(...)` ابدا، عدّل على `data` نفسه ثم `save_data()`.

## ملاحظات

- لو ملف فيه غلط، البوت يطبع `FAILED to load ...` مع الخطأ ويكمّل شغل بباقي الملفات.
- لازم تفعّل **Message Content Intent** و **Server Members Intent** من Discord Developer Portal.
- اخطاء الكومندات (صلاحيات، ارجومنت ناقص، الخ) تتعالج في `events/on_command_error.py` و `events/on_app_command_error.py`.

## Console log (core/log.py)
Everything the bot does is printed in the terminal, one line each:
`MSG` messages (server/#channel, who, text), `EDIT`, `DEL`, `CMD`/`SLASH` commands, `ECO` money,
`LOTTERY`, `ADMIN`, `MOD` (ban/clear/send/embed), `JOIN`/`LEAVE`, `PANEL`, `BOT`, `ERROR`.
A message with a banned word is never printed, only a `BLOCK` line (who, where, language).
To log something in your own command:  `from core.log import log, who, where`  then  `log("ECO", f"{who(user)} did x")`.
With the panel (`python -m panel`) the same lines show in the terminal AND in the panel console.
Banned words: en.txt and ar.txt (one per line).
