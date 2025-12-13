import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
// Fetch API'si Node.js 18+ ile yerleşik gelir, ekstra paket gerekmez.

admin.initializeApp();
const db = admin.firestore();

const BASE_SCORE_MULTIPLIER = 10;
const MAX_SPEED_KMH = 30;

// Yardımcı Fonksiyon: Expo Push Notification Gönder
const sendExpoPushNotification = async (token: string, title: string, body: string, data: any = {}) => {
    if (!token) return;

    const message = {
        to: token,
        sound: 'default',
        title: title,
        body: body,
        data: data,
    };

    try {
        await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Accept-encoding': 'gzip, deflate',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(message),
        });
    } catch (error) {
        logger.error("Push notification error:", error);
    }
};

export const processRoute = onDocumentCreated("pending_routes/{routeId}", async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    const routeId = event.params.routeId;
    if (!data) return;

    const userId = data.userId;
    if (!userId) {
        await snapshot.ref.update({ status: "rejected", rejectionReason: "User ID eksik" });
        return;
    }

    try {
        // 1. Hız Kontrolü
        const distanceKm = Number(data.clientCalculatedDistance) || 0;
        const durationSeconds = Number(data.durationSeconds) || 1;
        const durationHours = durationSeconds / 3600;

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

        const userRef = db.collection("users").doc(userId);
        const userDoc = await userRef.get();

        if (userDoc.exists) {
            const userData = userDoc.data();
            if (userData?.inventory?.activePotion === 'x2_potion') {
                baseScore *= 2;
                await userRef.update({ "inventory.activePotion": null });
            }
        } else {
            await userRef.set({
                username: data.ownerName || "Bilinmeyen Fatih",
                totalScore: 0,
                createdAt: admin.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        }

        // 3. Gasp Kontrolü ve Bildirim (GELİŞMİŞ)
        // Bu rota daha önce başkasına ait miydi?
        // (Gerçek hayatta GeoHash sorgusu gerekir, burada basitleştirilmiş mantıkla simüle ediyoruz
        // veya pending_routes'a client'ın gönderdiği 'gaspedRoutes' listesine güveniyoruz - şimdilik)

        // Client'ın gönderdiği 'gaspedRoutes' listesi varsa işleyelim
        // (Not: Güvenlik için normalde bunu sunucuda hesaplamak gerekir ama şimdilik client verisini kullanıp bildirim atalım)
        const gaspedRoutesIds = data.gaspedRoutes || []; // Client'tan gelen ID listesi
        let gaspScore = 0;

        if (gaspedRoutesIds.length > 0) {
            for (const targetId of gaspedRoutesIds) {
                const targetRouteRef = db.collection("routes").doc(targetId);
                const targetDoc = await targetRouteRef.get();

                if (targetDoc.exists) {
                    const targetData = targetDoc.data();
                    // Eğer sahibi başkasıysa
                    if (targetData?.ownerId && targetData.ownerId !== userId) {
                        gaspScore += 5;

                        // Eski sahibine BİLDİRİM GÖNDER
                        const victimRef = db.collection("users").doc(targetData.ownerId);
                        const victimDoc = await victimRef.get();
                        const victimToken = victimDoc.data()?.expoPushToken;

                        if (victimToken) {
                            await sendExpoPushNotification(
                                victimToken,
                                "⚔️ ALANIN GİTTİ!",
                                `${data.ownerName || 'Biri'} senin bir bölgeni ele geçirdi!`,
                                { type: 'gasp', routeId: targetId }
                            );
                            logger.info(`Gasp bildirimi gönderildi: ${targetData.ownerId}`);
                        }

                        // Rotanın sahibini güncelle
                        await targetRouteRef.update({
                            ownerId: userId,
                            ownerName: data.ownerName || "Bilinmeyen Fatih",
                            claimedAt: admin.firestore.FieldValue.serverTimestamp(),
                            gaspScore: admin.firestore.FieldValue.increment(5)
                        });
                    }
                }
            }
        }

        // 4. Rota Onaylandı
        await db.collection("routes").doc(routeId).set({
            ...data,
            baseScore,
            gaspScore,
            claimedAt: admin.firestore.FieldValue.serverTimestamp(),
            verified: true,
            status: admin.firestore.FieldValue.delete(),
            deviceInfo: admin.firestore.FieldValue.delete()
        });

        // 5. Kullanıcı Puanını Güncelle
        await userRef.update({
            totalDistance: admin.firestore.FieldValue.increment(distanceKm),
            totalRoutes: admin.firestore.FieldValue.increment(1),
            totalScore: admin.firestore.FieldValue.increment(baseScore + gaspScore),
            weeklyScore: admin.firestore.FieldValue.increment(baseScore + gaspScore)
        });

        await snapshot.ref.delete();

    } catch (error: any) {
        logger.error("Hata:", error);
        await snapshot.ref.update({ status: "error", errorMessage: error.message });
    }
});
