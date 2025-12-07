import React, { useEffect, useRef } from 'react';
import { Text, StyleSheet, Animated, View, Platform, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SHADOWS, FONT_SIZES, SPACING } from '../constants/theme';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

interface ToastProps {
    message: string;
    type: ToastType;
    onHide: () => void;
    visible: boolean;
}

const Toast = ({ message, type, onHide, visible }: ToastProps) => {
    const insets = useSafeAreaInsets();
    const translateY = useRef(new Animated.Value(-150)).current;
    const opacity = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) {
            Animated.parallel([
                Animated.spring(translateY, {
                    toValue: 0,
                    useNativeDriver: true,
                    friction: 5
                }),
                Animated.timing(opacity, {
                    toValue: 1,
                    duration: 300,
                    useNativeDriver: true
                })
            ]).start();

            // 4 saniye sonra otomatik kapat
            const timer = setTimeout(() => {
                hideToast();
            }, 4000);

            return () => clearTimeout(timer);
        } else {
            hideToast();
        }
    }, [visible]);

    const hideToast = () => {
        Animated.parallel([
            Animated.timing(translateY, {
                toValue: -150,
                duration: 300,
                useNativeDriver: true
            }),
            Animated.timing(opacity, {
                toValue: 0,
                duration: 200,
                useNativeDriver: true
            })
        ]).start(() => {
            if (visible) onHide();
        });
    };

    const getIcon = () => {
        switch (type) {
            case 'success': return 'check-circle';
            case 'error': return 'alert-circle';
            case 'warning': return 'alert';
            case 'info': return 'information';
            default: return 'information';
        }
    };

    const getColors = () => {
        switch (type) {
            case 'success': return { bg: '#4CAF50', text: 'white' };
            case 'error': return { bg: '#F44336', text: 'white' };
            case 'warning': return { bg: '#FF9800', text: 'white' };
            case 'info': return { bg: '#2196F3', text: 'white' };
            default: return { bg: '#333', text: 'white' };
        }
    };

    const { bg, text: textColor } = getColors();

    return (
        <Animated.View
            style={[
                styles.container,
                {
                    top: insets.top + 10,
                    transform: [{ translateY }],
                    opacity
                }
            ]}
        >
            <TouchableOpacity
                style={[styles.content, { backgroundColor: bg }]}
                onPress={hideToast}
                activeOpacity={0.9}
            >
                <MaterialCommunityIcons name={getIcon()} size={24} color={textColor} style={styles.icon} />
                <Text style={[styles.text, { color: textColor }]}>{message}</Text>
            </TouchableOpacity>
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        left: 20,
        right: 20,
        zIndex: 9999,
        alignItems: 'center',
    },
    content: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 12,
        width: '100%',
        ...SHADOWS.medium,
    },
    icon: {
        marginRight: 12,
    },
    text: {
        fontSize: FONT_SIZES.m,
        fontWeight: '600',
        flex: 1,
    }
});

export default Toast;