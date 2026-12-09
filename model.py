"""ENSO model: logistic regression per forecast horizon (1,3,6,9,12 months ahead)."""
import json, os, numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import accuracy_score
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
HORIZONS = [1, 3, 6, 9, 12]          # classes are sorted: E (El Nino), L (La Nina), N (Neutral)

def load():
    d = pd.read_csv(f"{D}/enso_merged_monthly.csv")
    d.index = pd.to_datetime(dict(year=d.Year, month=d.Month, day=1)); return d

def oni_series():
    return pd.read_csv(f"{D}/oni_long.csv", parse_dates=["Date"]).set_index("Date").ONI

def features(d):
    r = lambda s: s.rolling(3).mean()
    n = r(d.Nino34_Anom)
    return pd.DataFrame({"n": n, "dn": n - n.shift(3), "w": r(d.WWV_Total_Anomaly) / 1e14,
                         "t": r(d.T300_Anomaly), "o": r(d.OLR_Anom_CentralPac)})

def labels(d):
    o = oni_series().reindex(d.index)
    l = pd.Series(np.where(o >= .5, "E", np.where(o <= -.5, "L", "N")), index=d.index); l[o.isna()] = np.nan; return l

mk = lambda: LogisticRegression(C=.5, max_iter=2000, class_weight="balanced")

def train():
    d = load(); F = features(d); L = labels(d); out = {}
    for h in HORIZONS:
        y = L.shift(-h); ok = F.notna().all(axis=1) & y.notna()
        sc = StandardScaler().fit(F[ok].values); out[h] = (sc, mk().fit(sc.transform(F[ok].values), y[ok]))
    return out

def accuracy():
    """Expanding-window test on unseen 5-year blocks (1996-2025) vs a 'phase stays the same' baseline."""
    p = f"{D}/accuracy.json"
    if os.path.exists(p): return json.load(open(p))
    d = load(); F = features(d); L = labels(d); now = pd.Series(np.where(F.n >= .5, "E", np.where(F.n <= -.5, "L", "N")), index=d.index); res = {}
    for h in HORIZONS:
        y = L.shift(-h); ok = F.notna().all(axis=1) & y.notna(); X, Y = F[ok], y[ok]; td = X.index + pd.DateOffset(months=h); yt, yp = [], []
        for s in range(1996, 2026, 5):
            ts, te = pd.Timestamp(s, 1, 1), pd.Timestamp(s + 5, 1, 1); m = td < ts; t = (X.index >= ts) & (X.index < te)
            if m.sum() < 120 or t.sum() == 0: continue
            sc = StandardScaler().fit(X[m].values); yp += list(mk().fit(sc.transform(X[m].values), Y[m]).predict(sc.transform(X[t].values))); yt += list(Y[t])
        k = now.notna() & y.notna() & (d.index >= "1996-01-01")
        res[str(h)] = {"acc": round(accuracy_score(yt, yp), 3), "base": round(accuracy_score(y[k], now[k]), 3)}
    json.dump(res, open(p, "w")); return res

def latest():
    F = features(load()).dropna(); return {"x": [round(v, 3) for v in F.iloc[-1]], "date": F.index[-1].strftime("%b %Y")}

def predict(models, h, x):
    sc, m = models[h]; return [round(float(v), 4) for v in m.predict_proba(sc.transform([x]))[0]]   # [El Nino, La Nina, Neutral]

FEATURE_META = [
    {"key": "n", "label": "Niño 3.4 Anomaly", "unit": "°C", "min": -2.5, "max": 3.0, "step": 0.05},
    {"key": "dn", "label": "3-Month Trend (Δ)", "unit": "°C", "min": -2.0, "max": 2.0, "step": 0.05},
    {"key": "w", "label": "Warm Water Volume", "unit": "×10¹⁴ m³", "min": -4.0, "max": 4.0, "step": 0.1},
    {"key": "t", "label": "T300 Subsurface Temp", "unit": "°C", "min": -2.5, "max": 2.5, "step": 0.05},
    {"key": "o", "label": "Central Pacific OLR", "unit": "W/m²", "min": -50.0, "max": 50.0, "step": 0.5},
]

def predict_detailed(models, h, x):
    """Return class probabilities, predicted class, and per-feature log-odds contributions."""
    sc, m = models[h]
    arr = np.array([x], dtype=float)
    z = sc.transform(arr)[0]
    probs = [round(float(v), 4) for v in m.predict_proba(sc.transform(arr))[0]]
    classes = list(m.classes_)  # ['E', 'L', 'N']
    top_idx = int(np.argmax(probs))
    contribs = {}
    for ci, cls in enumerate(classes):
        contribs[cls] = [round(float(m.coef_[ci, j] * z[j]), 4) for j in range(len(x))]
    return {
        "horizon": h,
        "probs": probs,
        "predicted": classes[top_idx],
        "z": [round(float(v), 3) for v in z],
        "contribs": contribs,
    }

def predict_all(models, x):
    """Run forecast and feature attribution across all horizons (1, 3, 6, 9, 12 months)."""
    return {str(h): predict_detailed(models, h, x) for h in HORIZONS}

def historical_context():
    """Return monthly feature vectors (1980-present) with actual future outcomes for hindcast replay."""
    d = load()
    F = features(d)
    L = labels(d)
    oni = oni_series().reindex(d.index)
    records = []
    for i, dt in enumerate(d.index):
        row = d.iloc[i]
        f_row = F.iloc[i]
        actuals = {}
        for h in HORIZONS:
            if i + h < len(d):
                lbl = L.iloc[i + h]
                ov = oni.iloc[i + h]
                actuals[str(h)] = {
                    "label": None if pd.isna(lbl) else str(lbl),
                    "oni": None if pd.isna(ov) else round(float(ov), 2),
                }
            else:
                actuals[str(h)] = {"label": None, "oni": None}
        records.append({
            "date": dt.strftime("%Y-%m"),
            "label": dt.strftime("%b %Y"),
            "nino34": None if pd.isna(row.Nino34_Anom) else round(float(row.Nino34_Anom), 2),
            "oni": None if pd.isna(oni.iloc[i]) else round(float(oni.iloc[i]), 2),
            "soi": None if pd.isna(row.SOI) else round(float(row.SOI), 2),
            "wwv": None if pd.isna(row.WWV_Total_Anomaly) else round(float(row.WWV_Total_Anomaly / 1e14), 2),
            "t300": None if pd.isna(row.T300_Anomaly) else round(float(row.T300_Anomaly), 2),
            "olr": None if pd.isna(row.OLR_Anom_CentralPac) else round(float(row.OLR_Anom_CentralPac), 1),
            "x": None if f_row.isna().any() else [round(float(v), 3) for v in f_row],
            "actuals": actuals,
        })
    return records

def model_diagnostics(models):
    """Expose logistic regression weights, scaler stats, and sample counts per horizon."""
    d = load(); F = features(d); L = labels(d)
    out = {}
    for h in HORIZONS:
        sc, m = models[h]
        y = L.shift(-h)
        ok = F.notna().all(axis=1) & y.notna()
        counts = y[ok].value_counts().to_dict()
        out[str(h)] = {
            "samples": int(ok.sum()),
            "counts": {k: int(counts.get(k, 0)) for k in ["E", "L", "N"]},
            "mean": [round(float(v), 3) for v in sc.mean_],
            "scale": [round(float(v), 3) for v in sc.scale_],
            "coef": {cls: [round(float(v), 3) for v in m.coef_[idx]] for idx, cls in enumerate(m.classes_)},
            "intercept": {cls: round(float(m.intercept_[idx]), 3) for idx, cls in enumerate(m.classes_)},
        }
    return out

if __name__ == "__main__":
    print(accuracy()); print(latest())
