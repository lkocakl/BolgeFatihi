import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SocialState {
    friendRequestsCount: number;
    unreadMessagesCount: number;
    setCounts: (requests: number, messages: number) => void;
    reset: () => void;
}

export const useSocialStore = create<SocialState>()(
    persist(
        (set) => ({
            friendRequestsCount: 0,
            unreadMessagesCount: 0,
            setCounts: (requests, messages) => set({
                friendRequestsCount: requests,
                unreadMessagesCount: messages
            }),
            reset: () => set({ friendRequestsCount: 0, unreadMessagesCount: 0 })
        }),
        {
            name: 'social-storage',
            storage: createJSONStorage(() => AsyncStorage),
        }
    )
);