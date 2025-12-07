"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processRoute = void 0;
const firestore_1 = require("firebase-functions/v2/firestore");
const admin = __importStar(require("firebase-admin"));
const logger = __importStar(require("firebase-functions/logger"));
admin.initializeApp();
const db = admin.firestore();
// Puanlama Ayarları
const BASE_SCORE_MULTIPLIER = 10;
// const GASP_SCORE = 5; // [SİLİNDİ] Kullanılmadığı için hata veriyordu
const MAX_SPEED_KMH = 30; // Hile koruması için max hız
exports.processRoute = (0, firestore_1.onDocumentCreated)("pending_routes/{routeId}", async (event) => {
    var _a;
    const snapshot = event.data;
    if (!snapshot) {
        logger.error("Veri bulunamadı (No snapshot)");
        return;
    }
    const data = snapshot.data();
    const routeId = event.params.routeId;
    if (!data) {
        logger.error("Döküman boş");
        return;
    }
    try {
        // 1. Hile Kontrolü: Hız
        const distanceKm = data.clientCalculatedDistance || 0;
        const durationSeconds = data.durationSeconds || 1;
        const durationHours = durationSeconds / 3600;
        // Süre çok kısaysa hata ver
        if (durationHours <= 0.0001) {
            await snapshot.ref.update({ status: "rejected", rejectionReason: "Süre geçersiz" });
            return;
        }
        const speed = distanceKm / durationHours;
        if (speed > MAX_SPEED_KMH) {
            await snapshot.ref.update({ status: "rejected", rejectionReason: "Hız limiti aşıldı" });
            return;
        }
        // 2. Puan Hesapla
        let baseScore = Math.floor(distanceKm * BASE_SCORE_MULTIPLIER);
        // Kullanıcı envanterinde potion var mı kontrol et
        const userDoc = await db.collection("users").doc(data.userId).get();
        const userData = userDoc.data();
        if (((_a = userData === null || userData === void 0 ? void 0 : userData.inventory) === null || _a === void 0 ? void 0 : _a.activePotion) === 'x2_potion') {
            baseScore *= 2;
            // Potion'ı tüket
            await userDoc.ref.update({ "inventory.activePotion": null });
        }
        const gaspScore = 0;
        // 3. Rota Onaylandı - Asıl Tabloya Taşı
        await db.collection("routes").doc(routeId).set(Object.assign(Object.assign({}, data), { baseScore,
            gaspScore, claimedAt: admin.firestore.FieldValue.serverTimestamp(), verified: true, 
            // Gereksiz alanları temizle
            status: admin.firestore.FieldValue.delete(), deviceInfo: admin.firestore.FieldValue.delete() }));
        // 4. Kullanıcı Puanını Güncelle
        await db.collection("users").doc(data.userId).update({
            totalDistance: admin.firestore.FieldValue.increment(distanceKm),
            totalRoutes: admin.firestore.FieldValue.increment(1),
            totalScore: admin.firestore.FieldValue.increment(baseScore + gaspScore),
            weeklyScore: admin.firestore.FieldValue.increment(baseScore + gaspScore)
        });
        // 5. İşlem tamamlandı, pending kaydını sil
        await snapshot.ref.delete();
    }
    catch (error) {
        logger.error("Rota işleme hatası:", error);
        await snapshot.ref.update({ status: "error" });
    }
});
//# sourceMappingURL=index.js.map