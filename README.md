# ENSO Explorer (Flask)
History, detection and forecasting of El Niño / La Niña.

## Run
    pip install -r requirements.txt
    python app.py
Open http://127.0.0.1:5000

## Add your media
- Background video: `static/video/ocean.mp4` (short, muted loop; without it the animated gradient + waves show)
- Gallery images: `static/img/pic1.jpg` … `pic4.jpg`

## Files
- `model.py`  data loading, features, logistic-regression models (1, 3, 6, 9, 12 months), accuracy test
- `app.py`    Flask server: page `/` and forecast API `POST /api/predict`
- `data/`     enso_merged_monthly.csv (Niño 3.4, SOI, OLR, WWV, T300), oni_long.csv (ONI 1950-2026), accuracy.json
- `templates/index.html`, `static/` frontend (history chart, detection rule, forecast form)
Delete `data/accuracy.json` to recompute the accuracy table after changing data.
