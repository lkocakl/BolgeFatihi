import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, ScrollView } from 'react-native';
import { doc, getDoc, addDoc, collection, query, where, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from './firebaseConfig';
import { useUserStore } from './store/useUserStore'; // Kendi bilgilerimiz için
import { COLORS, SPACING, FONT_SIZES, SHADOWS } from './constants/theme';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useTheme } from './ThemeContext';
import { getLeagueInfo, sendPushNotification } from './utils'; // Lig bilgisi için
import { useAlert } from './AlertContext';

// Arkadaşlık Durumu Tipleri
type FriendStatus = 'loading' | 'me' | 'friend' | 'pending' | 'none';

interface UserProfile {
    username: string;
    totalScore: number;
    weeklyScore: number;
    totalDistance: number;
    totalRoutes: number;
    profileImage?: string;
    expoPushToken?: string;
    createdAt?: any;
}

const UserProfileScreen = ({ route, navigation }: any) => {
    const { userId, username: initialUsername, profileImage: initialImage } = route.params;

    // Kendi bilgilerimiz (Store'dan)
    const currentUser = useUserStore(state => state.user);
    const currentUserProfile = useUserStore(state => state.userProfile);

    const { colors, isDark } = useTheme();
    const { showAlert } = useAlert();

    const [profileData, setProfileData] = useState<UserProfile | null>(null);
    const [loading, setLoading] = useState(true);
    const [friendStatus, setFriendStatus] = useState<FriendStatus>('loading');
    const [actionLoading, setActionLoading] = useState(false);

    // 1. Profil Verisini ve Arkadaşlık Durumunu Çek
    useEffect(() => {
        const fetchData = async () => {
            if (!currentUser) return;

            try {
                // A. Hedef Kullanıcı Verisi
                const docRef = doc(db, "users", userId);
                const docSnap = await getDoc(docRef);

                if (docSnap.exists()) {
                    setProfileData(docSnap.data() as UserProfile);
                }

                // B. Durum Kontrolü
                if (currentUser.uid === userId) {
                    setFriendStatus('me');
                }
                else if (currentUserProfile?.friends?.includes(userId)) {
                    setFriendStatus('friend');
                }
                else {
                    // İstek atılmış mı kontrol et
                    const requestsRef = collection(db, "friend_requests");
                    const q = query(
                        requestsRef,
                        where("fromId", "==", currentUser.uid),
                        where("toId", "==", userId),
                        where("status", "==", "pending")
                    );
                    const requestSnap = await getDocs(q);

                    if (!requestSnap.empty) {
                        setFriendStatus('pending');
                    } else {
                        setFriendStatus('none');
                    }
                }
            } catch (error) {
                console.error("Profil yükleme hatası:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [userId, currentUser, currentUserProfile]);

    // 2. Arkadaş Ekleme İşlemi
    const handleSendRequest = async () => {
        if (!currentUser || !currentUserProfile || !profileData) return;

        setActionLoading(true);
        try {
            await addDoc(collection(db, "friend_requests"), {
                fromId: currentUser.uid,
                fromName: currentUserProfile.username,
                fromPhoto: currentUserProfile.profileImage || null,
                toId: userId,
                status: 'pending',
                createdAt: serverTimestamp()
            });

            setFriendStatus('pending');
            showAlert('Başarılı', 'Arkadaşlık isteği gönderildi!', 'success');

            // Bildirim Gönder
            if (profileData.expoPushToken) {
                sendPushNotification(
                    profileData.expoPushToken,
                    "Yeni Arkadaş İsteği! 👥",
                    `${currentUserProfile.username} seni arkadaş olarak eklemek istiyor.`,
                    { type: 'request' }
                );
            }

        } catch (error) {
            showAlert('Hata', 'İstek gönderilemedi.', 'error');
        } finally {
            setActionLoading(false);
        }
    };

    // 3. Mesajlaşma Ekranına Git
    const handleSendMessage = () => {
        // Chat ID oluştur (alfabetik sıraya göre birleştirilmiş ID)
        const chatId = [currentUser?.uid, userId].sort().join('_');

        navigation.navigate('ChatScreen', {
            chatId: chatId,
            friendId: userId,
            friendName: profileData?.username || initialUsername,
            profileImage: profileData?.profileImage || initialImage
        });
    };

    // --- Render Yardımcıları ---

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: colors.background }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    if (!profileData) {
        return (
            <View style={[styles.center, { backgroundColor: colors.background }]}>
                <Text style={{ color: colors.text }}>Kullanıcı bulunamadı.</Text>
            </View>
        );
    }

    // Görüntülenecek veriler (Veri tabanından gelmezse varsayılan değerler)
    const displayName = profileData.username || initialUsername || "İsimsiz Fatih";
    const displayImage = profileData.profileImage || initialImage;
    const league = getLeagueInfo(profileData.totalScore || 0);

    // Buton Render Mantığı
    const renderActionButton = () => {
        if (friendStatus === 'me') {
            return (
                <View style={[styles.statusBadge, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Text style={{ color: colors.textSecondary }}>Bu senin profilin</Text>
                </View>
            );
        }

        if (friendStatus === 'friend') {
            return (
                <View style={styles.actionRow}>
                    <View style={[styles.statusBadge, { backgroundColor: '#E8F5E9', borderColor: '#4CAF50' }]}>
                        <MaterialCommunityIcons name="check" size={16} color="#4CAF50" />
                        <Text style={[styles.statusText, { color: '#4CAF50' }]}>Arkadaşsınız</Text>
                    </View>
                    <TouchableOpacity style={[styles.msgButton, { backgroundColor: colors.secondary }]} onPress={handleSendMessage}>
                        <MaterialCommunityIcons name="message-text" size={20} color="white" />
                        <Text style={styles.btnText}>Mesaj</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        if (friendStatus === 'pending') {
            return (
                <View style={[styles.statusBadge, { backgroundColor: '#FFF3E0', borderColor: '#FF9800' }]}>
                    <MaterialCommunityIcons name="clock-outline" size={16} color="#FF9800" />
                    <Text style={[styles.statusText, { color: '#FF9800' }]}>İstek Gönderildi</Text>
                </View>
            );
        }

        return (
            <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: colors.primary }]}
                onPress={handleSendRequest}
                disabled={actionLoading}
            >
                {actionLoading ? (
                    <ActivityIndicator color="white" size="small" />
                ) : (
                    <>
                        <MaterialCommunityIcons name="account-plus" size={20} color="white" style={{ marginRight: 8 }} />
                        <Text style={styles.btnText}>Arkadaş Ekle</Text>
                    </>
                )}
            </TouchableOpacity>
        );
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <LinearGradient
                colors={isDark ? [colors.surface, colors.background] : [colors.surface, '#E3F2FD']}
                style={StyleSheet.absoluteFill}
            />

            <ScrollView contentContainerStyle={styles.scrollContent}>
                {/* --- HEADER --- */}
                <View style={[styles.headerCard, { backgroundColor: colors.surface }]}>
                    <View style={styles.avatarContainer}>
                        {displayImage ? (
                            <Image source={{ uri: displayImage }} style={styles.avatar} contentFit="cover" />
                        ) : (
                            <LinearGradient colors={['#BDBDBD', '#757575']} style={styles.avatarPlaceholder}>
                                <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
                            </LinearGradient>
                        )}
                        {/* Lig Rozeti */}
                        <View style={[styles.leagueBadge, { backgroundColor: league.color, borderColor: colors.surface }]}>
                            <MaterialCommunityIcons name={league.icon as any} size={14} color="white" />
                        </View>
                    </View>

                    <Text style={[styles.username, { color: colors.text }]}>{displayName}</Text>

                    {/* Lig İsmi */}
                    <Text style={[styles.leagueName, { color: league.color }]}>
                        {/* Burada çeviri kullanabilirsin t(league.name) */}
                        {league.name === 'league.bronze' ? 'Bronz Ligi' :
                            league.name === 'league.silver' ? 'Gümüş Ligi' :
                                league.name === 'league.gold' ? 'Altın Ligi' : 'Elmas Ligi'}
                    </Text>

                    <View style={styles.buttonContainer}>
                        {renderActionButton()}
                    </View>
                </View>

                {/* --- İSTATİSTİKLER --- */}
                <View style={styles.statsContainer}>
                    <View style={[styles.statBox, { backgroundColor: colors.surface }]}>
                        <MaterialCommunityIcons name="trophy" size={24} color="#FFD700" />
                        <Text style={[styles.statValue, { color: colors.text }]}>{profileData.totalScore}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Toplam Puan</Text>
                    </View>

                    <View style={[styles.statBox, { backgroundColor: colors.surface }]}>
                        <MaterialCommunityIcons name="map-marker-distance" size={24} color={colors.primary} />
                        <Text style={[styles.statValue, { color: colors.text }]}>{(profileData.totalDistance || 0).toFixed(1)}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Toplam KM</Text>
                    </View>

                    <View style={[styles.statBox, { backgroundColor: colors.surface }]}>
                        <MaterialCommunityIcons name="flag-variant" size={24} color="#F44336" />
                        <Text style={[styles.statValue, { color: colors.text }]}>{profileData.totalRoutes || 0}</Text>
                        <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Fetih</Text>
                    </View>
                </View>

                {/* --- EK BİLGİLER (Haftalık Skor vb.) --- */}
                <View style={[styles.infoCard, { backgroundColor: colors.surface }]}>
                    <View style={styles.infoRow}>
                        <View style={styles.infoIconBg}>
                            <MaterialCommunityIcons name="calendar-week" size={20} color={colors.secondary} />
                        </View>
                        <View style={styles.infoTextContainer}>
                            <Text style={[styles.infoTitle, { color: colors.textSecondary }]}>Bu Haftaki Puan</Text>
                            <Text style={[styles.infoValue, { color: colors.text }]}>{profileData.weeklyScore || 0}</Text>
                        </View>
                    </View>

                    {/* Kayıt tarihi gibi ekstra bilgiler eklenebilir */}
                    {profileData.createdAt && (
                        <View style={[styles.infoRow, { marginTop: SPACING.m }]}>
                            <View style={[styles.infoIconBg, { backgroundColor: '#E0F2F1' }]}>
                                <MaterialCommunityIcons name="account-clock" size={20} color="#009688" />
                            </View>
                            <View style={styles.infoTextContainer}>
                                <Text style={[styles.infoTitle, { color: colors.textSecondary }]}>Katılım</Text>
                                <Text style={[styles.infoValue, { color: colors.text }]}>
                                    {new Date(profileData.createdAt.seconds * 1000).getFullYear()}
                                </Text>
                            </View>
                        </View>
                    )}
                </View>

            </ScrollView>
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    scrollContent: { padding: SPACING.m, paddingBottom: 40 },

    // Header
    headerCard: {
        alignItems: 'center',
        padding: SPACING.l,
        borderRadius: 24,
        marginBottom: SPACING.m,
        ...SHADOWS.medium
    },
    avatarContainer: { position: 'relative', marginBottom: SPACING.s },
    avatar: { width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: 'white' },
    avatarPlaceholder: {
        width: 100, height: 100, borderRadius: 50,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 3, borderColor: 'white'
    },
    avatarText: { fontSize: 40, fontWeight: 'bold', color: 'white' },
    leagueBadge: {
        position: 'absolute', bottom: 0, right: 0,
        width: 28, height: 28, borderRadius: 14,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 2
    },
    username: { fontSize: FONT_SIZES.xl, fontWeight: '800', marginTop: SPACING.xs },
    leagueName: { fontSize: FONT_SIZES.s, fontWeight: '600', marginBottom: SPACING.m, textTransform: 'uppercase', letterSpacing: 1 },

    // Buttons
    buttonContainer: { marginTop: SPACING.s, width: '100%', alignItems: 'center' },
    actionButton: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        paddingVertical: 10, paddingHorizontal: 30, borderRadius: 25,
        elevation: 3, shadowColor: "#000", shadowOpacity: 0.2, shadowOffset: { width: 0, height: 2 }
    },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    msgButton: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20
    },
    statusBadge: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20,
        borderWidth: 1
    },
    statusText: { fontWeight: 'bold', fontSize: 13, marginLeft: 6 },
    btnText: { color: 'white', fontWeight: 'bold', fontSize: 14 },

    // Stats Grid
    statsContainer: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: SPACING.m },
    statBox: {
        flex: 1, alignItems: 'center', padding: SPACING.m,
        borderRadius: 16, marginHorizontal: 4,
        ...SHADOWS.small
    },
    statValue: { fontSize: 18, fontWeight: 'bold', marginVertical: 4 },
    statLabel: { fontSize: 11, fontWeight: '600' },

    // Info List
    infoCard: { borderRadius: 16, padding: SPACING.m, ...SHADOWS.small },
    infoRow: { flexDirection: 'row', alignItems: 'center' },
    infoIconBg: {
        width: 40, height: 40, borderRadius: 12, backgroundColor: '#E3F2FD',
        justifyContent: 'center', alignItems: 'center', marginRight: SPACING.m
    },
    infoTextContainer: { flex: 1 },
    infoTitle: { fontSize: 12, marginBottom: 2 },
    infoValue: { fontSize: 16, fontWeight: 'bold' }
});

export default UserProfileScreen;