import subprocess
import ipaddress
import platform
import re
from datetime import datetime
import os
from functools import wraps

from flask import Flask, jsonify, request, session
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash
try:
    from .config import get_db_connection
except ImportError:
    from config import get_db_connection

app = Flask(__name__)

# Konfigurasi keamanan session
secret_key = os.getenv("SECRET_KEY")
if not secret_key:
    raise RuntimeError("SECRET_KEY belum diatur di file .env")

app.secret_key = secret_key

app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE=os.getenv("SESSION_COOKIE_SAMESITE", "Lax"),
    SESSION_COOKIE_SECURE=os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true",
    PERMANENT_SESSION_LIFETIME=3600
)

# CORS untuk frontend lokal
origins = [
    x.strip()
    for x in os.getenv(
        "FRONTEND_ORIGINS",
        "http://127.0.0.1:5500,http://localhost:5500"
    ).split(",")
    if x.strip()
]

CORS(app, origins=origins, supports_credentials=True)


# Memeriksa apakah admin sudah login
def login_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        if not session.get("admin_id"):
            return jsonify({
                "status": "error",
                "message": "Silakan login terlebih dahulu."
            }), 401

        return function(*args, **kwargs)

    return wrapper


@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "status": "success",
        "message": "NetVision Backend API aktif"
    })


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({
        "status": "success",
        "message": "Backend berjalan"
    })


# Memeriksa koneksi database
@app.route("/api/db-test", methods=["GET"])
def db_test():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor()
        cursor.execute("SELECT DATABASE()")
        database = cursor.fetchone()[0]

        return jsonify({
            "status": "success",
            "message": "Koneksi database berhasil",
            "database": database
        })

    except Exception:
        app.logger.exception("Database connection failed")
        return jsonify({
            "status": "error",
            "message": "Koneksi database gagal."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()

# FUNGSI PENCATATAN AUDIT LOG
def log_activity(aktivitas, detail=None):
    connection = None
    cursor = None

    try:
        admin_id = session.get("admin_id")

        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute("""
            INSERT INTO audit_logs
            (admin_id, aktivitas, detail)
            VALUES (%s, %s, %s)
        """, (admin_id, aktivitas, detail))

        connection.commit()

    except Exception:
        app.logger.exception("Gagal menyimpan audit log")

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()

# LOGIN ADMIN
@app.route("/api/login", methods=["POST"])
def login():
    connection = None
    cursor = None

    try:
        data = request.get_json(silent=True) or {}

        username = str(data.get("username", "")).strip()
        password = str(data.get("password", ""))

        if not username or not password:
            return jsonify({
                "status": "error",
                "message": "Username dan password wajib diisi."
            }), 400

        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT id, username, password_hash
            FROM admins
            WHERE username = %s
            LIMIT 1
            """,
            (username,)
        )

        admin = cursor.fetchone()

        if not admin or not check_password_hash(
            admin["password_hash"], password
        ):
            return jsonify({
                "status": "error",
                "message": "Username atau password salah."
            }), 401

        session.clear()
        session["admin_id"] = admin["id"]
        session["admin_username"] = admin["username"]
        session.permanent = True

        log_activity(
    "Login",
    f"Admin {admin['username']} berhasil login.")

        return jsonify({
            "status": "success",
            "message": "Login berhasil.",
            "user": {
                "id": admin["id"],
                "username": admin["username"]
            }
        })

    except Exception:
        app.logger.exception("Login gagal")
        return jsonify({
            "status": "error",
            "message": "Terjadi kesalahan saat login."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()


# MEMERIKSA STATUS LOGIN
@app.route("/api/me", methods=["GET"])
def current_admin():
    if not session.get("admin_id"):
        return jsonify({
            "status": "error",
            "authenticated": False
        }), 401

    return jsonify({
        "status": "success",
        "authenticated": True,
        "user": {
            "id": session["admin_id"],
            "username": session["admin_username"]
        }
    })


# LOGOUT ADMIN
@app.route("/api/logout", methods=["POST"])
@login_required
def logout():
    log_activity(
        "Logout",
        f"Admin {session.get('admin_username')} berhasil logout."
    )

    session.clear()

    return jsonify({
        "status": "success",
        "message": "Logout berhasil."
    })

# MENGAMBIL DAFTAR PERANGKAT
@app.route("/api/devices", methods=["GET"])
@login_required
def get_devices():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("SELECT * FROM devices ORDER BY id DESC")
        devices = cursor.fetchall()

        return jsonify({
            "status": "success",
            "total": len(devices),
            "data": devices
        })

    except Exception:
        app.logger.exception("Gagal mengambil data perangkat")
        return jsonify({
            "status": "error",
            "message": "Gagal mengambil data perangkat."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()

# MONITORING KONEKTIVITAS DAN PENYIMPANAN RIWAYAT
@app.route("/api/monitoring/check", methods=["POST"])
@login_required
def check_network():
    connection = None
    cursor = None

    try:
        # AMBIL DATA PERANGKAT
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT id, nama_perangkat, ip_address
            FROM devices
            ORDER BY id ASC
        """)

        device_list = cursor.fetchall()

        cursor.close()
        cursor = None
        connection.close()
        connection = None

        results = []

        # PEMERIKSAAN KONEKTIVITAS
        for device in device_list:
            ip = str(device["ip_address"]).strip()

            try:
                ipaddress.ip_address(ip)
            except ValueError:
                results.append({
                    "id": device["id"],
                    "nama_perangkat": device["nama_perangkat"],
                    "ip_address": ip,
                    "status": "unknown",
                    "latency": None,
                    "packet_loss": None,
                    "message": "Alamat IP tidak valid."
                })
                continue

            if platform.system().lower() == "windows":
                command = ["ping", "-n", "3", "-w", "1000", ip]
            else:
                command = ["ping", "-c", "3", "-W", "1", ip]

            
            try:
                response = subprocess.run(
                    command,
                    capture_output=True,
                    text=True,
                    timeout=6
                )

                output = response.stdout + response.stderr

                
                # DETEKSI HASIL PING
                unreachable = (
                    "destination net unreachable" in output.lower()
                    or "destination host unreachable" in output.lower()
                    or "request timed out" in output.lower()
                    or "timed out" in output.lower()
                )

                # AMBIL LATENCY
                latency_matches = re.findall(
                    r"(?:time|waktu)\s*[=<]\s*([\d.,]+)\s*(?:ms|md|msec)",
                    output,
                    re.IGNORECASE
                )

                if latency_matches:
                    latency_values = [
                        float(value.replace(",", "."))
                        for value in latency_matches
                    ]
                    latency = round(
                        sum(latency_values) / len(latency_values), 2
                    )
                else:
                    latency = None

                # HITUNG PACKET LOSS DARI HASIL PING
                sent_match = re.search(
                    r"Sent\s*=\s*(\d+)",
                    output,
                    re.IGNORECASE
                )
                received_match = re.search(
                    r"Received\s*=\s*(\d+)",
                    output,
                    re.IGNORECASE
                )

                if sent_match and received_match:
                    sent = int(sent_match.group(1))
                    received = int(received_match.group(1))

                    packet_loss = (
                        ((sent - received) / sent) * 100
                        if sent > 0 else 100.0
                    )
                else:
                    packet_loss = 100.0

                # TENTUKAN STATUS
                if unreachable or packet_loss >= 100 or latency is None:
                    status = "offline"
                    message = "Perangkat tidak dapat dijangkau."
                else:
                    status = "online"
                    message = "Perangkat merespons ping."

            except subprocess.TimeoutExpired:
                status = "offline"
                latency = None
                packet_loss = 100.0
                message = "Ping melewati batas waktu."

            except Exception:
                app.logger.exception(
                    "Ping gagal untuk IP %s", ip
                )

                status = "unknown"
                latency = None
                packet_loss = None
                message = "Kesalahan pemeriksaan ping."


            results.append({
                "id": device["id"],
                "nama_perangkat": device["nama_perangkat"],
                "ip_address": ip,
                "status": status,
                "latency": latency,
                "packet_loss": packet_loss,
                "message": message
            })

        # SIMPAN HASIL KE DATABASE
        connection = get_db_connection()
        cursor = connection.cursor()

        # PERBARUI STATUS PERANGKAT
        status_data = [
            (result["status"], result["id"])
            for result in results
        ]

        if status_data:
            cursor.executemany("""
                UPDATE devices
                SET status = %s
                WHERE id = %s
            """, status_data)

        # SIAPKAN RIWAYAT MONITORING
        history_data = [
            (
                result["id"],
                result["status"],
                result["latency"],
                result["packet_loss"]
            )
            for result in results
            if result["status"] in ("online", "offline")
        ]

        saved_history = 0

        if history_data:
            cursor.executemany("""
                INSERT INTO monitoring_history
                (device_id, status, latency_ms, packet_loss)
                VALUES (%s, %s, %s, %s)
            """, history_data)

            saved_history = cursor.rowcount

        connection.commit()

        # HASIL PEMERIKSAAN
        return jsonify({
            "status": "success",
            "message": "Pemeriksaan jaringan selesai.",
            "total": len(results),
            "online": sum(
                1 for r in results if r["status"] == "online"
            ),
            "offline": sum(
                1 for r in results if r["status"] == "offline"
            ),
            "unknown": sum(
                1 for r in results if r["status"] == "unknown"
            ),
            "saved_history": saved_history,
            "data": results
        }), 200

    except Exception:
        if connection:
            connection.rollback()

        app.logger.exception("Monitoring jaringan gagal")

        return jsonify({
            "status": "error",
            "message": "Gagal melakukan pemeriksaan jaringan."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# MENGAMBIL RIWAYAT MONITORING
@app.route("/api/monitoring/history", methods=["GET"])
@login_required
def monitoring_history():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                mh.id,
                mh.device_id,
                d.nama_perangkat,
                d.ip_address,
                mh.status,
                mh.latency_ms,
                mh.packet_loss,
                mh.checked_at
            FROM monitoring_history mh
            LEFT JOIN devices d
                ON mh.device_id = d.id
            ORDER BY mh.checked_at DESC, mh.id DESC
            LIMIT 100
        """)

        data = cursor.fetchall()

        return jsonify({
            "success": True,
            "total": len(data),
            "data": data
        }), 200

    except Exception:
        app.logger.exception(
            "Gagal mengambil riwayat monitoring"
        )

        return jsonify({
            "success": False,
            "message": "Gagal mengambil riwayat monitoring."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()

# ========================================
# API AUDIT LOG
# ========================================
@app.route("/api/audit-logs", methods=["GET"])
@login_required
def get_audit_logs():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                al.id,
                al.admin_id,
                a.username AS admin_username,
                al.aktivitas,
                al.detail,
                al.created_at
            FROM audit_logs al
            LEFT JOIN admins a ON al.admin_id = a.id
            ORDER BY al.created_at DESC, al.id DESC
        """)

        data = cursor.fetchall()

        return jsonify({
            "status": "success",
            "total": len(data),
            "data": data
        }), 200

    except Exception:
        app.logger.exception("Gagal mengambil Audit Log")

        return jsonify({
            "status": "error",
            "message": "Gagal mengambil data Audit Log."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()

# MENAMBAHKAN PERANGKAT
@app.route("/api/devices", methods=["POST"])
@login_required
def add_device():
    connection = None
    cursor = None

    try:
        data = request.get_json(silent=True) or {}

        nama = str(data.get("nama_perangkat", "")).strip()
        ip = str(data.get("ip_address", "")).strip()
        tipe = str(data.get("tipe", "")).strip()
        lokasi = str(data.get("lokasi") or "").strip()
        parent_id = str(data.get("parent_id") or "").strip() or None
        catatan = str(data.get("catatan") or "").strip() or None
        status = data.get("status", "unknown")

        if not nama or not ip or not tipe:
            return jsonify({
                "status": "error",
                "message": "Nama, IP address, dan tipe wajib diisi."
            }), 400

        if status not in ("online", "offline", "unknown"):
            return jsonify({
                "status": "error",
                "message": "Status perangkat tidak valid."
            }), 400

        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute(
            """
            INSERT INTO devices
            (nama_perangkat, ip_address, tipe, lokasi,
             status, parent_id, catatan)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (nama, ip, tipe, lokasi, status, parent_id, catatan)
        )

        connection.commit()

        log_activity(
        "Tambah Perangkat",
        f"Admin {session.get('admin_username')} menambahkan perangkat "
        f"{nama} dengan IP {ip}, tipe {tipe}, lokasi {lokasi or '-'}."
        )

        return jsonify({
            "status": "success",
            "message": "Perangkat berhasil ditambahkan.",
            "id": cursor.lastrowid
        }), 201

    except Exception as e:
        if connection:
            connection.rollback()

        app.logger.exception("Gagal menambahkan perangkat")

        if getattr(e, "errno", None) == 1062:
            return jsonify({
                "status": "error",
                "message": "IP address sudah digunakan."
            }), 409

        return jsonify({
            "status": "error",
            "message": "Gagal menambahkan perangkat."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()



# MENGEDIT PERANGKAT
@app.route("/api/devices/<int:device_id>", methods=["PUT"])
@login_required
def update_device(device_id):
    connection = None
    cursor = None

    try:
        data = request.get_json(silent=True) or {}

        allowed_fields = {
            "nama_perangkat": "nama_perangkat",
            "ip_address": "ip_address",
            "tipe": "tipe",
            "lokasi": "lokasi",
            "status": "status",
            "parent_id": "parent_id",
            "catatan": "catatan"
        }

        updates = {}

        for field, column in allowed_fields.items():
            if field not in data:
                continue

            value = data[field]

            if field in ("nama_perangkat", "ip_address", "tipe"):
                value = str(value or "").strip()

                if not value:
                    return jsonify({
                        "status": "error",
                        "message": f"{field} wajib diisi."
                    }), 400

            elif field in ("lokasi", "catatan", "parent_id"):
                value = str(value or "").strip() or None

            elif field == "status":
                if value not in ("online", "offline", "unknown"):
                    return jsonify({
                        "status": "error",
                        "message": "Status perangkat tidak valid."
                    }), 400

            updates[column] = value

        if not updates:
            return jsonify({
                "status": "error",
                "message": "Tidak ada data yang diperbarui."
            }), 400

        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute(
            """
            SELECT id, nama_perangkat
            FROM devices
            WHERE id = %s
            """,
            (device_id,)
        )

        perangkat = cursor.fetchone()

        if not perangkat:
            return jsonify({
                "status": "error",
                "message": "Perangkat tidak ditemukan."
            }), 404

        set_clause = ", ".join(
            f"{column} = %s" for column in updates
        )

        values = list(updates.values())
        values.append(device_id)

        cursor.execute(
            f"UPDATE devices SET {set_clause} WHERE id = %s",
            tuple(values)
        )

        connection.commit()

        perubahan = ", ".join(
            f"{field}: {value if value is not None else '-'}"
            for field, value in updates.items()
        )

        log_activity(
            "Edit Perangkat",
            f"Admin {session.get('admin_username')} mengedit "
            f"perangkat {perangkat[1]} (ID: {device_id}). "
            f"Perubahan: {perubahan}."
        )

        return jsonify({
            "status": "success",
            "message": "Perangkat berhasil diperbarui."
        }), 200

    except Exception as e:
        if connection:
            connection.rollback()

        app.logger.exception("Gagal memperbarui perangkat")

        if getattr(e, "errno", None) == 1062:
            return jsonify({
                "status": "error",
                "message": "IP address sudah digunakan perangkat lain."
            }), 409

        return jsonify({
            "status": "error",
            "message": "Gagal memperbarui perangkat."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()

# MENGUBAH STATUS PERANGKAT
@app.route("/api/devices/<int:device_id>/status", methods=["POST"])
@login_required
def update_device_status(device_id):
    connection = None
    cursor = None

    try:
        data = request.get_json(silent=True) or {}
        status = data.get("status")

        if status not in ("online", "offline", "unknown"):
            return jsonify({
                "status": "error",
                "message": "Status harus online, offline, atau unknown."
            }), 400

        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute(
            "UPDATE devices SET status = %s WHERE id = %s",
            (status, device_id)
        )

        if cursor.rowcount == 0:
            cursor.execute(
                "SELECT id FROM devices WHERE id = %s",
                (device_id,)
            )

            if not cursor.fetchone():
                return jsonify({
                    "status": "error",
                    "message": "Perangkat tidak ditemukan."
                }), 404

        connection.commit()

        return jsonify({
            "status": "success",
            "message": "Status perangkat berhasil diperbarui.",
            "status_perangkat": status
        })

    except Exception:
        if connection:
            connection.rollback()

        app.logger.exception("Gagal mengubah status perangkat")

        return jsonify({
            "status": "error",
            "message": "Gagal mengubah status perangkat."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()


# MENGHAPUS PERANGKAT
@app.route("/api/devices/<int:device_id>", methods=["DELETE"])
@login_required
def delete_device(device_id):
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor()

        # AMBIL DATA PERANGKAT SEBELUM DIHAPUS
        cursor.execute(
            """
            SELECT id, nama_perangkat, ip_address, tipe, lokasi
            FROM devices
            WHERE id = %s
            """,
            (device_id,)
        )

        perangkat = cursor.fetchone()

        if not perangkat:
            return jsonify({
                "status": "error",
                "message": "Perangkat tidak ditemukan."
            }), 404

        # HAPUS PERANGKAT
        cursor.execute(
            "DELETE FROM devices WHERE id = %s",
            (device_id,)
        )

        connection.commit()

        # CATAT AKTIVITAS AUDIT LOG
        log_activity(
            "Hapus Perangkat",
            f"Admin {session.get('admin_username')} menghapus "
            f"perangkat {perangkat[1]} "
            f"(IP: {perangkat[2]}, tipe: {perangkat[3]}, "
            f"lokasi: {perangkat[4] or '-'})."
        )

        return jsonify({
            "status": "success",
            "message": "Perangkat berhasil dihapus."
        })

    except Exception:
        if connection:
            connection.rollback()

        app.logger.exception("Gagal menghapus perangkat")

        return jsonify({
            "status": "error",
            "message": "Gagal menghapus perangkat."
        }), 500

    finally:
        if cursor:
            cursor.close()
        if connection and connection.is_connected():
            connection.close()


# ========================================
# MANAJEMEN ADMINISTRATOR
# ========================================


import re

# MENGAMBIL DAFTAR ADMINISTRATOR
@app.route("/api/admins", methods=["GET"])
@login_required
def get_admins():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT id, username, created_at
            FROM admins
            ORDER BY id ASC
        """)

        data = cursor.fetchall()

        return jsonify({
            "status": "success",
            "total": len(data),
            "data": data
        }), 200

    except Exception:
        app.logger.exception(
            "Gagal mengambil data administrator"
        )

        return jsonify({
            "status": "error",
            "message": "Gagal mengambil data administrator."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# MENAMBAHKAN ADMINISTRATOR
@app.route("/api/admins", methods=["POST"])
@login_required
def add_admin():
    connection = None
    cursor = None

    try:
        data = request.get_json(silent=True)

        if not isinstance(data, dict):
            return jsonify({
                "status": "error",
                "message": "Format data tidak valid."
            }), 400

        username = str(data.get("username", "")).strip()
        password = str(data.get("password", ""))

        # VALIDASI USERNAME DAN PASSWORD
        if not username or not password:
            return jsonify({
                "status": "error",
                "message": "Username dan password wajib diisi."
            }), 400

        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,50}", username):
            return jsonify({
                "status": "error",
                "message": (
                    "Username hanya boleh berisi huruf, angka, "
                    "titik, garis bawah, dan tanda hubung "
                    "(3-50 karakter)."
                )
            }), 400

        if len(password) < 8:
            return jsonify({
                "status": "error",
                "message": "Password minimal 8 karakter."
            }), 400

        if len(password) > 128:
            return jsonify({
                "status": "error",
                "message": "Password maksimal 128 karakter."
            }), 400

        connection = get_db_connection()
        cursor = connection.cursor()

        # PERIKSA USERNAME DUPLIKAT
        cursor.execute(
            "SELECT id FROM admins WHERE username = %s",
            (username,)
        )

        if cursor.fetchone():
            return jsonify({
                "status": "error",
                "message": "Username sudah digunakan."
            }), 409

        # HASH PASSWORD
        password_hash = generate_password_hash(password)

        cursor.execute("""
            INSERT INTO admins (username, password_hash)
            VALUES (%s, %s)
        """, (username, password_hash))

        connection.commit()

        # CATAT AKTIVITAS
        log_activity(
            "Tambah Administrator",
            f"Admin {session.get('admin_username')} "
            f"menambahkan administrator {username}."
        )

        return jsonify({
            "status": "success",
            "message": "Administrator berhasil ditambahkan."
        }), 201

    except Exception as e:
        if connection:
            connection.rollback()

        app.logger.exception(
            "Gagal menambahkan administrator"
        )

        # PENANGANAN USERNAME DUPLIKAT
        if getattr(e, "errno", None) == 1062:
            return jsonify({
                "status": "error",
                "message": "Username sudah digunakan."
            }), 409

        return jsonify({
            "status": "error",
            "message": "Gagal menambahkan administrator."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()

# ========================================
# MENJALANKAN SERVER NETVISION
# BAGIAN INI HARUS PALING BAWAH
# ========================================

if __name__ == "__main__":
    print("=== DAFTAR ROUTE NETVISION ===")
    print(app.url_map)

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )

   
