# Discord Bot

بوت ديسكورد بـ Python (discord.py): كومندات `!` و `/`، نظام فلوس، قرعة، حظر كلمات، لوحة تحكم بالمتصفح.

## التشغيل

1. `pip install -r requirements.txt`
2. انسخ `apikeys.example.json` وسمّيه `apikeys.json` وحط التوكن (أو انسخ `apikeys.json` القديم لنفس مكان `main.py`).
3. شغّل واحدة من:
   - `python main.py` (البوت بس)
   - `python -m panel --start` (البوت ويا لوحة التحكم، شوف [panel/README.md](panel/README.md)). لا تشغّل الثنين بنفس الوقت.

لازم تفعّل **Message Content Intent** و **Server Members Intent** من Discord Developer Portal.
البوت يحتاج صلاحية **Manage Messages** حتى يحذف الكلمات الممنوعة.

## الهيكل

```
main.py              <- يشغّل البوت بس
apikeys.json         <- التوكن (لا تشاركه)
data.json            <- owners / admins
economy.json         <- الفلوس والقرعات ونسبة الحظ (يتسوى لحاله)
en.txt / ar.txt      <- الكلمات الممنوعة، كلمة بكل سطر
log.log              <- سجل كل شي يصير (يتسوى لحاله)
panel_config.json    <- باسوورد اللوحة (يتسوى لحاله)
core/                <- الاشياء المشتركة
    bot.py           <- ينشئ البوت ويحمّل كل ملفات commands/ و events/ تلقائي
    config.py        <- الـ IDs والتوكن
    storage.py       <- data و admins و save_data()
    permissions.py   <- ديكوريترز الصلاحيات
    restart.py       <- منطق الريستارت
    log.py           <- الطباعة بالتيرمنال وحفظها بـ log.log
    wordfilter.py    <- كشف الكلمات الممنوعة
commands/            <- كل كوماند بملف لحاله (commands/economy/ مجلد الفلوس)
events/              <- كل event بملف لحاله
panel/               <- لوحة التحكم (صفحة ويب)
```

## الكومندات

| الكوماند | الاختصارات العربية | مين يستخدمه |
|---|---|---|
| `balance` | `رصيد` `فلوسي` `فلوس` (`bal`) | الكل |
| `daily` | `يومي` `راتب` | الكل، كل 8 ساعات |
| `work` | `عمل` `شغل` | الكل، كل 8 ساعات |
| `pay @شخص مبلغ` | `حول` `تحويل` | الكل |
| `coinflip مبلغ heads/tails` | `عملة` `قلب` (`cf`) | الكل، 3 مرات كل 12 ساعة |
| `leaderboard` | `توب` `المتصدرين` (`lb`, `top`) | الكل |
| `addmoney` / `removemoney` | `اضف` / `انقص` | الادمنز |
| `lottery رسوم` | `قرعة` | الادمنز (زر البدء والالغاء للاونر بس) |
| `addflips` | `محاولات` `انكي` | الاونرز |
| `setluck نسبة` | `الحظ` `حظ` (`luck`) | الاونرز |
| `send` / `ban` / `rrestart` (`!` بس) | | ادمن / اونر / اونر |
| `clear` `embed` | | الادمنز (`/` بس) |
| `add_admin` `remove_admin` `restart` | | الاونرز (`/` بس) |
| `join` | | الكل (`/`، يدخل الروم الصوتي) |

البوت يرد بالعربي إذا الرسالة فيها عربي، وبالانكليزي غير هيج.
تفاصيل نظام الفلوس والأرقام: [commands/economy/README.md](commands/economy/README.md).

### الراتب اليومي
إذا 2% من فلوس الشخص أقل من 500 ياخذ 500، وإذا أكثر ياخذ 4% من فلوسه.

## الكلمات الممنوعة

اي رسالة فيها كلمة من `en.txt` او `ar.txt` تنحذف ويتخصم من صاحبها 100 فلوس (ويطلع تحذير 8 ثواني).
- كلمة كاملة بس (`class` ما تنحذف بسبب `ass`)، وبالعربي يتجاهل التشكيل والتطويل وتكرار الحروف.
- الكلمة الممنوعة **ما تنطبع** بالتيرمنال ولا بـ `log.log`، يطلع بس سطر `BLOCK`.
- الاعدادات (الخصم، مدة التحذير، استثناء الادمنز) بأول `events/on_message.py`.
- بعد تعديل القوائم اعمل ريستارت.

## سجل الكونسول (core/log.py)

كل شي يسوّيه البوت ينطبع بالتيرمنال، سطر لكل حدث، وينحفظ بـ `log.log` (مع التاريخ، وبعد 5 ميغا ينتقل لـ `log.log.1` ويحذف الاقدم):

`MSG` رسائل (سيرفر/#قناة، مين، النص) · `EDIT` · `DEL` · `CMD` / `SLASH` كومندات · `ECO` فلوس · `LOTTERY` · `ADMIN` · `MOD` (ban/clear/send/embed) · `JOIN` / `LEAVE` · `PANEL` · `BOT` · `ERROR`

لو تريد تسجل شي بكوماندك:

```python
from core.log import log, who, where
log("ECO", f"{who(user)} سوى شي")
```

ملاحظة: Termux ما يعرض العربي صح (حروف مقطعة ومعكوسة)، بس `log.log` وكونسول اللوحة يعرضونه صح.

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
- اخطاء الكومندات (صلاحيات، ارجومنت ناقص، الخ) تتعالج في `events/on_command_error.py` و `events/on_app_command_error.py`.
- اذا حدّثت البوت بملفات جديدة لا تستبدل `apikeys.json` و `data.json` و `economy.json`، فيهم بياناتك.
