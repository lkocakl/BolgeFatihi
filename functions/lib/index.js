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
const MAX_SPEED_KMH = 30; // Hile koruması için max hız (Test için artırabilirsiniz)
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
    // Kullanıcı ID kontrolü
    const userId = data.userId;
    if (!userId) {
        logger.error("User ID eksik, işlem iptal edildi.");
        await snapshot.ref.update({ status: "rejected", rejectionReason: "User ID eksik" });
        return;
    }
    try {
        logger.info(`Rota işleniyor: ${routeId} - Kullanıcı: ${userId}`);
        // 1. Hile Kontrolü: Hız
        const distanceKm = Number(data.clientCalculatedDistance) || 0;
        const durationSeconds = Number(data.durationSeconds) || 1;
        const durationHours = durationSeconds / 3600;
        // Süre çok kısaysa hata ver
        if (durationHours <= 0.0001) {
            logger.warn(`Süre çok kısa: ${durationSeconds}s`);
            await snapshot.ref.update({ status: "rejected", rejectionReason: "Süre geçersiz" });
            return;
        }
        const speed = distanceKm / durationHours;
        logger.info(`Hesaplanan Hız: ${speed.toFixed(2)} km/h`);
        if (speed > MAX_SPEED_KMH) {
            logger.warn(`Hız limiti aşıldı: ${speed.toFixed(2)} km/h`);
            await snapshot.ref.update({ status: "rejected", rejectionReason: "Hız limiti aşıldı" });
            return;
        }
        // 2. Puan Hesapla
        let baseScore = Math.floor(distanceKm * BASE_SCORE_MULTIPLIER);
        // Kullanıcı verisini çek (Hata vermemesi için try-catch içinde değil, doğrudan ref ile işlem yapacağız)
        const userRef = db.collection("users").doc(userId);
        const userDoc = await userRef.get();
        // Envanter kontrolü
        if (userDoc.exists) {
            const userData = userDoc.data();
            if (((_a = userData === null || userData === void 0 ? void 0 : userData.inventory) === null || _a === void 0 ? void 0 : _a.activePotion) === 'x2_potion') {
                baseScore *= 2;
                await userRef.update({ "inventory.activePotion": null });
                logger.info("x2 Potion kullanıldı.");
            }
        }
        else {
            // Kullanıcı dökümanı yoksa oluştur (Crash olmaması için)
            logger.warn(`Kullanıcı dökümanı bulunamadı, yeni oluşturuluyor: ${userId}`);
            await userRef.set({
                username: data.ownerName || "Bilinmeyen Fatih",
                totalScore: 0,
                createdAt: admin.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        }
        const gaspScore = 0;
        // 3. Rota Onaylandı - Asıl Tabloya Taşı
        // Verileri açıkça seçiyoruz (Spread operatörü ...data yerine)
        const approvedRouteData = {
            userId: userId,
            ownerId: data.ownerId || userId,
            ownerName: data.ownerName || "Bilinmeyen Fatih",
            coords: data.coords || [],
            distanceKm: distanceKm,
            durationSeconds: durationSeconds,
            geohash: data.geohash || "",
            baseScore: baseScore,
            gaspScore: gaspScore,
            claimedAt: admin.firestore.FieldValue.serverTimestamp(),
            verified: true
        };
        await db.collection("routes").doc(routeId).set(approvedRouteData);
        logger.info("Rota 'routes' koleksiyonuna eklendi.");
        // 4. Kullanıcı Puanını Güncelle
        await userRef.update({
            totalDistance: admin.firestore.FieldValue.increment(distanceKm),
            totalRoutes: admin.firestore.FieldValue.increment(1),
            totalScore: admin.firestore.FieldValue.increment(baseScore + gaspScore),
            weeklyScore: admin.firestore.FieldValue.increment(baseScore + gaspScore)
        });
        logger.info("Kullanıcı puanı güncellendi.");
        // 5. İşlem tamamlandı, pending kaydını sil
        await snapshot.ref.delete();
        logger.info("Pending kaydı silindi. İşlem Başarılı.");
    }
    catch (error) {
        logger.error("Rota işleme KRİTİK HATA:", error);
        // Hatanın detayını veritabanına yazalım ki görebilelim
        await snapshot.ref.update({
            status: "error",
            errorMessage: error.message || "Bilinmeyen hata"
        });
    }
});
//# sourceMappingURL=index.js.map