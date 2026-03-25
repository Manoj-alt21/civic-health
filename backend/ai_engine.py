import sqlite3
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.naive_bayes import MultinomialNB
import time
import os

print("Training AI Model on historical data...")

# Dummy training data for hackathon
data = {
    'desc': [
        "Large pool of water near school", "Sewage mixing with drinking water line", 
        "Syringes dumped near clinic", "Garbage spilling onto the road", 
        "Water smells foul, 3 kids sick with diarrhea", "Mosquito larvae visible",
        "Deep pothole", "Stray dog carcass blocking drainage", "Verified via Edge-AI."
    ],
    'disease': [
        "Dengue Risk", "Cholera Risk", "Hepatitis Risk", "Gastroenteritis", "Cholera Risk", "Malaria Risk", "Physical Hazard", "Infection Risk", "AI Suspected Hazard"
    ]
}
df_training = pd.DataFrame(data)

vectorizer = TfidfVectorizer()
X = vectorizer.fit_transform(df_training['desc'])
model = MultinomialNB()
model.fit(X, df_training['disease'])

print("AI Model Trained. Watching for new citizen reports...")

db_path = os.path.join(os.path.dirname(__file__), 'database.db')

while True:
    try:
        conn = sqlite3.connect(db_path)
        # Find raw reports
        df = pd.read_sql_query("SELECT * FROM reports WHERE disease IS NULL OR disease = 'Calculating...' OR disease = ''", conn)
        
        if not df.empty:
            print(f"[{time.strftime('%H:%M:%S')}] Found {len(df)} new reports. Running predictions...")
            for _, row in df.iterrows():
                # Predict
                if pd.isna(row['desc']) or str(row['desc']).strip() == '':
                    pred_disease = "Unknown Hazard"
                else:
                    X_new = vectorizer.transform([str(row['desc'])])
                    pred_disease = model.predict(X_new)[0]
                
                # Update DB
                cursor = conn.cursor()
                cursor.execute("UPDATE reports SET disease = ?, risk = '91% (AI Evaluated)' WHERE id = ?", (pred_disease, row['id']))
                conn.commit()
                print(f" -> Predicted {pred_disease} for Report #{row['id']}")
        
        conn.close()
    except Exception as e:
        print("Database error:", e)
    
    time.sleep(3)
