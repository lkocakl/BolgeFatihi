import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { User } from 'firebase/auth';
import { UserProfile } from '../types';

interface UserState {
    user: User | null;
    userProfile: UserProfile | null;
    loading: boolean;
    setUser: (user: User | null) => void;
    setUserProfile: (profile: UserProfile | null) => void;
    setLoading: (loading: boolean) => void;
    logout: () => void;
}

export const useUserStore = create<UserState>()(
    persist(
        (set) => ({
            user: null,
            userProfile: null,
            loading: true,
            setUser: (user) => set({ user }),
            setUserProfile: (userProfile) => set({ userProfile }),
            setLoading: (loading) => set({ loading }),
            logout: () => set({ user: null, userProfile: null, loading: false }),
        }),
        {
            name: 'user-storage', // Benzersiz depolama adı
            storage: createJSONStorage(() => AsyncStorage), // React Native için AsyncStorage kullan
            // Sadece userProfile'ı kaydet (user objesi Firebase Auth tarafından yönetiliyor)
            partialize: (state) => ({ userProfile: state.userProfile }),
        }
    )
);