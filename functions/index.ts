import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";

admin.initializeApp();
const db = admin.firestore();

// Puanlama Ayarları
const BASE_SCORE_MULTIPLIER = 10;
// const GASP_SCORE = 5; // [SİLİNDİ] Kullanılmadığı için hata veriyordu
const MAX_SPEED_KMH = 30; // Hile koruması için max hız

export const processRoute = onDocumentCreated("pending_routes/{routeId}", async (event) => {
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

        if (userData?.inventory?.activePotion === 'x2_potion') {
            baseScore *= 2;
            // Potion'ı tüket
            await userDoc.ref.update({ "inventory.activePotion": null });
        }

        const gaspScore = 0;

        // 3. Rota Onaylandı - Asıl Tabloya Taşı
        await db.collection("routes").doc(routeId).set({
            ...data,
            baseScore,
            gaspScore,
            claimedAt: admin.firestore.FieldValue.serverTimestamp(),
            verified: true,
            // Gereksiz alanları temizle
            status: admin.firestore.FieldValue.delete(),
            deviceInfo: admin.firestore.FieldValue.delete()
        });

        // 4. Kullanıcı Puanını Güncelle
        await db.collection("users").doc(data.userId).update({
            totalDistance: admin.firestore.FieldValue.increment(distanceKm),
            totalRoutes: admin.firestore.FieldValue.increment(1),
            totalScore: admin.firestore.FieldValue.increment(baseScore + gaspScore),
            weeklyScore: admin.firestore.FieldValue.increment(baseScore + gaspScore)
        });

        // 5. İşlem tamamlandı, pending kaydını sil
        await snapshot.ref.delete();

    } catch (error) {
        logger.error("Rota işleme hatası:", error);
        await snapshot.ref.update({ status: "error" });
    }
});