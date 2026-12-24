import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Delete, Lock, Send } from 'lucide-react-native';
import { BottomSheet } from './BottomSheet';
import { colors, radius, spacing } from '../theme';

interface Props {
  visible: boolean;
  mobileTail: string;
  purposeLabel: string | null;
  busy: boolean;
  errorText?: string | null;
  attemptsLeft?: number | null;
  onSubmitDigits: (digits: string) => void;
  onTapDemoSms: () => void;
  onCancel: () => void;
}

/**
 * Rule 4 isolated OTP keypad sheet:
 * - Actual digit string lives ONLY inside `digitsRef` and goes directly to `/keypad`.
 * - React state stores ONLY `count` so digits are never rendered, logged, or exposed to accessibility trees.
 * - Requires all 6 digits before sending so accidental partial taps never burn lockout attempts.
 * - Cannot be dismissed accidentally by tapping backdrop while OTP is pending.
 */
export function OtpKeypadSheet({
  visible,
  mobileTail,
  purposeLabel,
  busy,
  errorText,
  attemptsLeft,
  onSubmitDigits,
  onTapDemoSms,
  onCancel,
}: Props) {
  const digitsRef = useRef('');
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!visible) {
      digitsRef.current = '';
      setCount(0);
    }
  }, [visible]);

  useEffect(() => {
    if (errorText) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  }, [errorText]);

  const tapDigit = (d: string) => {
    if (busy || digitsRef.current.length >= 6) return;
    void Haptics.selectionAsync().catch(() => {});
    digitsRef.current += d;
    setCount(digitsRef.current.length);
  };

  const tapBackspace = () => {
    if (busy || digitsRef.current.length === 0) return;
    void Haptics.selectionAsync().catch(() => {});
    digitsRef.current = digitsRef.current.slice(0, -1);
    setCount(digitsRef.current.length);
  };

  const tapSend = () => {
    const val = digitsRef.current;
    if (busy || val.length !== 6) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    digitsRef.current = '';
    setCount(0);
    onSubmitDigits(val);
  };

  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <BottomSheet visible={visible} dismissable={false}>
      <View style={styles.header}>
        <View style={styles.lockBadge}>
          <Lock size={16} color={colors.brand} />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Enter 6-digit code</Text>
          <Text style={styles.subtitle}>
            Sent to •••• {mobileTail}{purposeLabel ? ` · ${purposeLabel}` : ''}
          </Text>
        </View>
      </View>

      <Text style={styles.privacy}>
        Digits go straight to the bank gateway and are never shown to the AI or read aloud.
      </Text>

      {errorText ? (
        <View style={styles.errorBox} accessibilityLiveRegion="polite">
          <Text style={styles.errorText}>
            {errorText}
            {typeof attemptsLeft === 'number' && attemptsLeft > 0
              ? ` (${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left)`
              : ''}
          </Text>
        </View>
      ) : null}

      <View
        style={styles.dots}
        accessibilityLabel={`${count} of 6 digits entered`}
      >
        {Array.from({ length: 6 }).map((_, i) => (
          <View
            key={i}
            style={[styles.dot, i < count ? styles.dotFilled : styles.dotEmpty]}
          />
        ))}
      </View>
      <Text style={styles.hint}>
        {count < 6 ? `Enter all 6 digits (${count}/6)` : 'Ready — tap send to verify'}
      </Text>

      <View style={styles.grid}>
        {rows.map((row, ri) => (
          <View style={styles.row} key={ri}>
            {row.map((d) => (
              <Pressable
                key={d}
                disabled={busy}
                onPress={() => tapDigit(d)}
                accessibilityRole="button"
                accessibilityLabel={`Digit ${d}`}
                style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
              >
                <Text style={styles.keyText}>{d}</Text>
              </Pressable>
            ))}
          </View>
        ))}
        <View style={styles.row}>
          <Pressable
            disabled={busy || count === 0}
            onPress={tapBackspace}
            accessibilityRole="button"
            accessibilityLabel="Delete digit"
            style={({ pressed }) => [styles.key, styles.keyAlt, pressed && styles.keyPressed]}
          >
            <Delete size={20} color={colors.ink} />
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={() => tapDigit('0')}
            accessibilityRole="button"
            accessibilityLabel="Digit 0"
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
          >
            <Text style={styles.keyText}>0</Text>
          </Pressable>
          <Pressable
            disabled={busy || count !== 6}
            onPress={tapSend}
            accessibilityRole="button"
            accessibilityLabel="Verify code"
            style={({ pressed }) => [
              styles.key,
              styles.keySend,
              (busy || count !== 6) && styles.keyDisabled,
              pressed && styles.keySendPressed,
            ]}
          >
            <Send size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable
          disabled={busy}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onTapDemoSms();
          }}
          style={({ pressed }) => [styles.demoBtn, pressed && styles.keyPressed]}
        >
          <Text style={styles.demoBtnText}>Tap demo SMS</Text>
        </Pressable>
        <Pressable
          disabled={busy}
          onPress={onCancel}
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.keyPressed]}
        >
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: spacing.xs,
  },
  lockBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  privacy: {
    fontSize: 12.5,
    color: colors.muted,
    lineHeight: 18,
    marginTop: spacing.xs,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  hint: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.muted,
    marginBottom: spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  errorBox: {
    marginTop: spacing.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  dotEmpty: {
    borderWidth: 1.5,
    borderColor: colors.hairline,
    backgroundColor: colors.bg,
  },
  dotFilled: {
    backgroundColor: colors.brand,
  },
  grid: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  key: {
    flex: 1,
    height: 54,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyAlt: {
    backgroundColor: colors.surfaceMuted,
  },
  keySend: {
    backgroundColor: colors.brand,
  },
  keySendPressed: {
    backgroundColor: colors.brandPressed,
  },
  keyDisabled: {
    opacity: 0.4,
  },
  keyPressed: {
    backgroundColor: colors.hairline,
  },
  keyText: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.md,
  },
  demoBtn: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoBtnText: {
    color: colors.brand,
    fontWeight: '700',
    fontSize: 14,
  },
  cancelBtn: {
    height: 46,
    paddingHorizontal: 20,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: colors.ink,
    fontWeight: '600',
    fontSize: 14,
  },
});
