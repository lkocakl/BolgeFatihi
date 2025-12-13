import { create } from 'zustand';

interface SocialState {
    friendRequestsCount: number;
    unreadMessagesCount: number;
    setCounts: (requests: number, messages: number) => void;
    reset: () => void;
}

export const useSocialStore = create<SocialState>((set) => ({
    friendRequestsCount: 0,
    unreadMessagesCount: 0,
    setCounts: (requests, messages) => set({
        friendRequestsCount: requests,
        unreadMessagesCount: messages
    }),
    reset: () => set({ friendRequestsCount: 0, unreadMessagesCount: 0 })
}));
