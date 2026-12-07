/*
 * KONFIGURASI API NETVISION
 *
 * Lokal:
 * http://127.0.0.1:5000/api
 *
 * Production:
 * Ganti dengan alamat backend Flask setelah hosting tersedia.
 */

window.NETVISION_API_BASE =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
        ? "http://127.0.0.1:5000/api"
        : "https://kerjapraktek-production-bf42a9b7.up.railway.app/api";
