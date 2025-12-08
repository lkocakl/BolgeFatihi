import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";

admin.initializeApp();
const db = admin.firestore();

// Puanlama Ayarları
const BASE_SCORE_MULTIPLIER = 10;
const MAX_SPEED_KMH = 30; // Hile koruması için max hız (Test için artırabilirsiniz)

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
            if (userData?.inventory?.activePotion === 'x2_potion') {
                baseScore *= 2;
                await userRef.update({ "inventory.activePotion": null });
                logger.info("x2 Potion kullanıldı.");
            }
        } else {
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
            coords: data.coords || [], // GeoPoint dizisi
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

    } catch (error: any) {
        logger.error("Rota işleme KRİTİK HATA:", error);
        // Hatanın detayını veritabanına yazalım ki görebilelim
        await snapshot.ref.update({
            status: "error",
            errorMessage: error.message || "Bilinmeyen hata"
        });
    }
});