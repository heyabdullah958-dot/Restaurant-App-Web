import os
import requests

base_url = os.environ.get("E2E_BASE_URL", "https://restaurant-app-web.onrender.com")

def check_admin_login():
    url = f"{base_url}/api/auth/login/"
    payload = {
        "username": os.environ.get("E2E_ADMIN_USERNAME", "admin"),
        "password": os.environ.get("E2E_ADMIN_PASSWORD", ""),
    }
    print("Testing admin login...")
    try:
        res = requests.post(url, json=payload)
        print(f"Status Code: {res.status_code}")
        if res.status_code == 200:
            print("SUCCESS: Logged in as Admin!")
            print("Response:", res.json())
        else:
            print("FAILED:", res.text)
    except Exception as e:
        print("Error:", e)

if __name__ == "__main__":
    check_admin_login()
