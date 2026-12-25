import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { Mic, Phone, Shield } from 'lucide-react-native';
import { colors } from '../theme';

export type OrbPhase = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'otp';

interface Props {
  phase: OrbPhase;
  size?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
}

/**
 * Quiet, native-thread voice orb — the single focal visual on Home and Active Call.
 * Uses only RN Animated native driver so idle frames cost zero JS overhead.
 */
export function VoiceOrb({ phase, size = 136, onPress, accessibilityLabel }: Props) {
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pulse.stopAnimation();
    if (phase === 'idle' || phase === 'otp') {
      pulse.setValue(0);
      return;
    }
    const duration = phase === 'thinking' ? 900 : phase === 'speaking' ? 750 : 1200;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, pulse]);

  const outerScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, phase === 'speaking' ? 1.24 : 1.15],
  });
  const outerOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [phase === 'idle' ? 0.1 : 0.24, 0.06],
  });
  const innerScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, phase === 'thinking' ? 1.05 : 1.08],
  });

  const coreColor = phase === 'otp' ? colors.warn : colors.brand;
  const Icon = phase === 'otp' ? Shield : phase === 'idle' ? Phone : Mic;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'image'}
      accessibilityLabel={accessibilityLabel ?? 'AUreka voice control'}
      style={[styles.wrap, { width: size * 1.4, height: size * 1.4 }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            width: size * 1.22,
            height: size * 1.22,
            borderRadius: (size * 1.22) / 2,
            backgroundColor: coreColor,
            opacity: outerOpacity,
            transform: [{ scale: outerScale }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.core,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: coreColor,
            transform: [{ scale: innerScale }],
          },
        ]}
      >
        <View style={[styles.innerRing, { width: size * 0.78, height: size * 0.78, borderRadius: size * 0.39 }]}>
          <Icon size={Math.round(size * 0.3)} color="#FFFFFF" strokeWidth={2} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
  },
  core: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#611829',
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  innerRing: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
});
