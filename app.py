import os
from flask import Flask, render_template, request, jsonify
import model

app = Flask(__name__)
MODELS = model.train()
ACC = model.accuracy()
ONI = model.oni_series()
LATEST = model.latest()
HISTORY = model.historical_context()
DIAGNOSTICS = model.model_diagnostics(MODELS)

@app.route("/")
def index():
    has_video = os.path.exists(os.path.join(app.static_folder, "video", "ocean.mp4"))
    data = {
        "start": ONI.index[0].strftime("%Y-%m"),
        "oni": [int(round(v * 100)) for v in ONI],
        "models": ACC,
        "latest": LATEST["x"],
        "latest_date": LATEST["date"],
        "features": model.FEATURE_META,
        "diagnostics": DIAGNOSTICS,
        "history": HISTORY,
    }
    return render_template("index.html", data=data, has_video=has_video)

@app.post("/api/predict")
def predict():
    j = request.get_json(force=True)
    return jsonify(model.predict(MODELS, int(j["horizon"]), [float(v) for v in j["x"]]))

@app.post("/api/predict_all")
def predict_all():
    j = request.get_json(force=True)
    x = [float(v) for v in j["x"]]
    return jsonify(model.predict_all(MODELS, x))

@app.get("/api/history")
def history():
    return jsonify(HISTORY)

@app.get("/api/model_info")
def model_info():
    return jsonify({"accuracy": ACC, "diagnostics": DIAGNOSTICS, "features": model.FEATURE_META})

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
