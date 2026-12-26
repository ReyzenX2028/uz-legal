# Публикация UZ LEGAL (бесплатно): Neon + Render + Vercel

Стек: Frontend — Vercel (Hobby, бесплатно), Backend — Render (Free),
База данных — Neon PostgreSQL (Free, данные не сбрасываются при перезапуске).

Ограничения бесплатных тарифов:
- Render Free: сервис «засыпает» после ~15 минут без запросов; первый запрос после сна идёт ~30–60 секунд. Трафик/часы ограничены.
- Neon Free: 0,5 ГБ БД; вычислительный узел «засыпает» при простое и просыпается несколько секунд.
- Vercel Hobby: бесплатный тариф для личных/некоммерческих проектов.

## Порядок деплоя

### 1) База данных Neon
1. Откройте https://console.neon.tech — зарегистрируйтесь (GitHub/Google/email).
2. «Create project» → имя `uz-legal`, регион ближайший к EU.
3. В проекте скопируйте «Connection string» (Direct connection, с `sslmode=require`). Это секрет — никому не отправляйте.

### 2) Репозиторий GitHub
1. Откройте https://github.com/new — создайте публичный репозиторий `uz-legal` (без README).
2. Запушьте код (команды — в финальном отчёте агента; локальный коммит уже сделан).

### 3) Backend на Render
1. Откройте https://dashboard.render.com → «New +» → «Blueprint» → выберите репозиторий `uz-legal`. Render сам подхватит `render.yaml`.
2. После создания сервиса откройте Environment и вставьте:
   - `DATABASE_URL` — строка подключения Neon из шага 1;
   - `UZLEGAL_CORS_ORIGINS` — пока пусто или `https://localhost:5173`;
   - `UZLEGAL_FRONTEND_URL` — пусто (добавите после Vercel).
3. Дождитесь деплоя. Проверьте `https://<ваш-сервис>.onrender.com/api/health` → `{"status":"ok",...}`.
   При этом автоматически создаются таблицы и импортируются 2 закона + 30 вопросов (`scripts/init_db.py`).

### 4) Frontend на Vercel
1. Откройте https://vercel.com/new → импортируйте репозиторий `uz-legal`.
2. Root Directory: `frontend`. Framework: Vite (определится сам).
3. Environment Variables: `VITE_API_URL=https://<ваш-сервис>.onrender.com` (URL из шага 3, без слэша в конце).
4. Deploy. Вы получите публичный HTTPS-адрес вида `https://uz-legal.vercel.app`.

### 5) Разрешить CORS для боевого домена
1. В Render → Environment: `UZLEGAL_CORS_ORIGINS=https://<домен-верчела>`, `UZLEGAL_FRONTEND_URL=https://<домен-верчела>`.
2. «Manual Deploy» → сервис перезапустится (~1 минута), данные в Neon сохранятся.

## Проверка после деплоя
- Открыть сайт по HTTPS-ссылке с телефона и компьютера.
- Пройти игру из 30 карточек до итогового экрана (прогресс пишется в Neon).
- Проверить поиск, помощника и проверку утверждений.
- Если первый запрос «долгий» — это Render просыпается после сна (норма для Free).

## Обслуживание
- Обновление кода: `git push` → Render и Vercel передеплоятся сами.
- Смена секретов: только в панелях Neon/Render/Vercel, никогда в коде.
- Документация API (`/api/docs`) в проде отключена (`UZLEGAL_DOCS=0`).
