import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Text, FlatList, ActivityIndicator, RefreshControl, TouchableOpacity } from 'react-native';
import { collection, query, orderBy, limit, getDocs, where, documentId } from 'firebase/firestore';
import { useNavigation } from '@react-navigation/native';
import { db } from './firebaseConfig';
import { SPACING, FONT_SIZES, SHADOWS } from './constants/theme';
import { useTheme } from './ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useUserStore } from './store/useUserStore';
import { Image } from 'expo-image'; // [DÜZELTME] expo-image kullanıldı

interface UserEntry {
  userId: string;
  username: string;
  totalScore: number;
  weeklyScore?: number;
  profileImage?: string;
}

const LeaderboardScreen = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();

  // [DÜZELTME] Hem user hem userProfile çekildi
  const user = useUserStore(state => state.user);
  const userProfile = useUserStore(state => state.userProfile);

  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<UserEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [timeFilter, setTimeFilter] = useState<'weekly' | 'all_time'>('weekly');
  const [scopeFilter, setScopeFilter] = useState<'global' | 'friends'>('global');

  const fetchLeaderboard = async () => {
    setLoading(true);
    try {
      const usersRef = collection(db, "users");
      const orderByField = timeFilter === 'weekly' ? 'weeklyScore' : 'totalScore';
      let q;

      // Arkadaş Filtresi Kontrolü
      if (scopeFilter === 'friends' && userProfile?.friends && userProfile.friends.length > 0) {

        // İlk 10 arkadaşı al (Firestore 'in' limiti nedeniyle)
        const friendsToQuery = userProfile.friends.slice(0, 10);

        // [DÜZELTME] Kendi ID'mizi user.uid üzerinden alıyoruz
        if (user?.uid) {
          friendsToQuery.push(user.uid);
        }

        q = query(
          usersRef,
          where(documentId(), 'in', friendsToQuery),
          orderBy(orderByField, "desc")
        );
      } else if (scopeFilter === 'friends' && (!userProfile?.friends || userProfile.friends.length === 0)) {
        // Arkadaş yoksa boş liste
        setLeaderboard([]);
        setLoading(false);
        setRefreshing(false);
        return;
      } else {
        // Genel Sıralama
        q = query(usersRef, orderBy(orderByField, "desc"), limit(50));
      }

      const querySnapshot = await getDocs(q);
      const users: UserEntry[] = [];

      querySnapshot.forEach((doc) => {
        const data = doc.data();
        const wScore = data.weeklyScore || 0;

        if (timeFilter === 'weekly' && wScore === 0) return;

        users.push({
          userId: doc.id,
          username: data.username || 'İsimsiz Fatih',
          totalScore: data.totalScore || 0,
          weeklyScore: wScore,
          profileImage: data.profileImage
        });
      });

      // Manuel sıralama (Firestore index hatası ihtimaline karşı)
      users.sort((a, b) => {
        const scoreA = timeFilter === 'weekly' ? (a.weeklyScore || 0) : a.totalScore;
        const scoreB = timeFilter === 'weekly' ? (b.weeklyScore || 0) : b.totalScore;
        return scoreB - scoreA;
      });

      setLeaderboard(users);
    } catch (error) {
      console.error("Liderlik tablosu hatası:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard();
  }, [timeFilter, scopeFilter]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchLeaderboard();
  };

  const renderItem = ({ item, index }: { item: UserEntry, index: number }) => {
    const isTop3 = index < 3;
    const rankColor = index === 0 ? '#FFD700' : index === 1 ? '#C0C0C0' : index === 2 ? '#CD7F32' : colors.textSecondary;
    const displayScore = timeFilter === 'weekly' ? item.weeklyScore : item.totalScore;

    const handlePress = () => {
      (navigation as any).navigate('UserProfileScreen', {
        userId: item.userId,
        username: item.username,
        profileImage: item.profileImage
      });
    };

    return (
      <TouchableOpacity onPress={handlePress} activeOpacity={0.7}>
        <View style={[
          styles.row,
          { backgroundColor: colors.surface },
          isTop3 && { backgroundColor: isDark ? '#2C2C2C' : '#FFFDE7', borderColor: isDark ? '#444' : 'rgba(255, 215, 0, 0.3)', borderWidth: 1 }
        ]}>
          <View style={styles.rankContainer}>
            {index === 0 ? (
              <MaterialCommunityIcons name="crown" size={24} color="#FFD700" />
            ) : (
              <Text style={[styles.rank, { color: rankColor }]}>#{index + 1}</Text>
            )}
          </View>
          <View style={styles.userInfo}>
            {/* [DÜZELTME] Image bileşeni expo-image'dan geliyor */}
            {item.profileImage ? (
              <Image
                source={{ uri: item.profileImage }}
                style={styles.avatar}
                contentFit="cover"
              />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>{item.username.charAt(0).toUpperCase()}</Text>
              </View>
            )}
            <Text style={[styles.username, { color: colors.text }, isTop3 && { color: colors.primaryDark }]}>{item.username}</Text>
          </View>
          <View style={styles.scoreContainer}>
            <Text style={[styles.score, { color: isTop3 ? colors.primary : colors.secondaryDark }]}>
              {displayScore} PTS
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient colors={isDark ? [colors.surface, colors.background] : [colors.surface, '#F0F4C3']} style={StyleSheet.absoluteFill} />

      <View style={[styles.headerContainer, { backgroundColor: colors.surface }]}>
        <Text style={[styles.headerTitle, { color: colors.primaryDark }]}>{t('leaderboard.title')}</Text>

        {/* Üst Filtre (Global / Arkadaşlar) */}
        <View style={styles.scopeFilterContainer}>
          <TouchableOpacity
            style={[styles.scopeButton, scopeFilter === 'global' && { backgroundColor: colors.primary }]}
            onPress={() => setScopeFilter('global')}>
            <Text style={[styles.scopeText, scopeFilter === 'global' ? { color: 'white' } : { color: colors.textSecondary }]}>{t('leaderboard.global')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.scopeButton, scopeFilter === 'friends' && { backgroundColor: colors.primary }]}
            onPress={() => setScopeFilter('friends')}>
            <Text style={[styles.scopeText, scopeFilter === 'friends' ? { color: 'white' } : { color: colors.textSecondary }]}>{t('leaderboard.friends')}</Text>
          </TouchableOpacity>
        </View>

        {/* Alt Filtre (Haftalık / Tüm Zamanlar) */}
        <View style={[styles.tabContainer, { backgroundColor: isDark ? '#333' : '#F0F0F0' }]}>
          <TouchableOpacity
            style={[styles.tab, timeFilter === 'weekly' && { backgroundColor: isDark ? '#444' : 'white', ...SHADOWS.small }]}
            onPress={() => setTimeFilter('weekly')}
          >
            <Text style={[styles.tabText, { color: timeFilter === 'weekly' ? colors.primary : colors.textSecondary }]}>{t('leaderboard.weekly')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, timeFilter === 'all_time' && { backgroundColor: isDark ? '#444' : 'white', ...SHADOWS.small }]}
            onPress={() => setTimeFilter('all_time')}
          >
            <Text style={[styles.tabText, { color: timeFilter === 'all_time' ? colors.primary : colors.textSecondary }]}>{t('leaderboard.allTime')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('common.loading')}</Text>
        </View>
      ) : (
        <FlatList
          data={leaderboard}
          keyExtractor={(item) => item.userId}
          renderItem={renderItem}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="trophy-broken" size={64} color={colors.textSecondary} />
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {scopeFilter === 'friends'
                  ? t('leaderboard.emptyFriends')
                  : (timeFilter === 'weekly' ? t('leaderboard.emptyWeekly') : t('leaderboard.emptyAllTime'))}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', marginTop: 50 },
  loadingText: { marginTop: SPACING.m, fontSize: FONT_SIZES.m },
  headerContainer: {
    paddingTop: SPACING.xl + 20,
    paddingBottom: SPACING.m,
    paddingHorizontal: SPACING.l,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    ...SHADOWS.small,
    zIndex: 10,
  },
  headerTitle: { fontSize: FONT_SIZES.xxl, fontWeight: '800', textAlign: 'center', marginBottom: SPACING.m },

  scopeFilterContainer: { flexDirection: 'row', justifyContent: 'center', marginBottom: SPACING.m, gap: 10 },
  scopeButton: { paddingVertical: 6, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: '#E0E0E0' },
  scopeText: { fontWeight: '600', fontSize: 14 },

  tabContainer: {
    flexDirection: 'row', borderRadius: 12, padding: 4
  },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 10 },
  tabText: { fontWeight: '600' },
  listContent: { paddingHorizontal: SPACING.m, paddingTop: SPACING.m, paddingBottom: SPACING.xl },
  row: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.m, marginBottom: SPACING.s, borderRadius: 16, ...SHADOWS.small,
  },
  rankContainer: { width: 40, alignItems: 'center', justifyContent: 'center' },
  rank: { fontSize: FONT_SIZES.l, fontWeight: '900' },
  userInfo: { flex: 1, marginLeft: SPACING.s, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 32, height: 32, borderRadius: 16, marginRight: 10 },
  avatarPlaceholder: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#E0E0E0', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  avatarText: { fontWeight: 'bold', color: '#555' },
  username: { fontSize: FONT_SIZES.m, fontWeight: '700' },
  scoreContainer: { alignItems: 'flex-end' },
  score: { fontSize: FONT_SIZES.l, fontWeight: '800' },
  emptyContainer: { padding: 40, alignItems: 'center', justifyContent: 'center', marginTop: 50 },
  emptyText: { marginTop: SPACING.m, fontSize: FONT_SIZES.m, textAlign: 'center' }
});

export default LeaderboardScreen;