# Vesta-site-joke

Сайт-шутка про LADA Vesta SW: облёт 3D-модели по скроллу, выбор цвета и допы с фразами из интервью АвтоВАЗа.

Онлайн: https://nester512.github.io/Vesta-site-joke/ (публикуется из `site/` при каждом пуше в `main`).

## Запуск

```bash
python3 -m http.server 5173 --directory site
```

Сайт откроется на http://localhost:5173. Демо для записи: `?demo` (без ролика в начале: `?demo&nohook`).

## Рендер ролика

Нужны Chrome и ffmpeg, сайт должен быть запущен на порту 5173.

```bash
cd render && npm install
node render.mjs   # покадровая съёмка демо -> out/demo_frames.mp4
node build.mjs    # хук + демо + звук -> out/vesta_demo_1080p60.mp4
```

## Модель

«Lada Vesta SW NG» by S.K., Sketchfab, лицензия CC BY 4.0.
