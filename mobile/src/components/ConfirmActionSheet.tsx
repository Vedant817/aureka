import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, ShieldCheck } from 'lucide-react-native';
import { BottomSheet } from './BottomSheet';
import { colors, radius, spacing } from '../theme';
import type { ActionPreviewView } from '../types';

interface Props {
  stage: 'confirm1' | 'confirm2' | null;
  preview?: ActionPreviewView | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmActionSheet({ stage, preview, busy, onConfirm, onCancel }: Props) {
  if (!stage) return null;
  const isPerm = preview?.op === 'block_perm' || stage === 'confirm2';
  const isFinal = stage === 'confirm2';

  const title = isFinal
    ? `Permanently block ${preview?.cardKind ?? ''} •••• ${preview?.last4 ?? ''}?`
    : isPerm
      ? `Review permanent block`
      : `Confirm ${preview?.cardKind ?? 'card'} change`;

  return (
    <BottomSheet visible dismissable={false}>
      <View style={styles.badgeRow}>
        <View style={[styles.badge, isPerm ? styles.badgeDanger : styles.badgeWarn]}>
          {isPerm ? (
            <AlertTriangle size={14} color={colors.danger} />
          ) : (
            <ShieldCheck size={14} color={colors.warn} />
          )}
          <Text style={[styles.badgeText, { color: isPerm ? colors.danger : colors.warn }]}>
            {isFinal ? 'Step 2 of 2 · Irreversible' : isPerm ? 'Step 1 of 2 · Review' : 'Confirm action'}
          </Text>
        </View>
      </View>

      <Text style={styles.title}>{title}</Text>
      <Text style={styles.desc}>
        {isPerm
          ? 'Permanent blocking cannot be undone and requires a replacement card. If your card is only misplaced, cancel and ask for a temporary block instead.'
          : 'Nothing changes on your card until you confirm.'}
      </Text>

      {preview ? (
        <View style={styles.table}>
          <View style={styles.tRow}>
            <Text style={[styles.tCell, styles.tHead]}>Setting</Text>
            <Text style={[styles.tCell, styles.tHead]}>Now</Text>
            <Text style={[styles.tCell, styles.tHead]}>After</Text>
          </View>
          {(
            [
              ['Status', preview.before.status, preview.after.status],
              ['ATM', preview.before.atm ? 'On' : 'Off', preview.after.atm ? 'On' : 'Off'],
              ['POS', preview.before.pos ? 'On' : 'Off', preview.after.pos ? 'On' : 'Off'],
              ['Online', preview.before.ecom ? 'On' : 'Off', preview.after.ecom ? 'On' : 'Off'],
            ] as const
          ).map(([label, before, after]) => {
            const changed = before !== after;
            return (
              <View style={styles.tRow} key={label}>
                <Text style={styles.tCell}>{label}</Text>
                <Text style={[styles.tCell, styles.muted]}>{before}</Text>
                <Text style={[styles.tCell, changed && { color: isPerm ? colors.danger : colors.brand, fontWeight: '700' }]}>
                  {after}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.buttons}>
        <Pressable
          disabled={busy}
          onPress={() => {
            void Haptics.impactAsync(
              isPerm ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium,
            ).catch(() => {});
            onConfirm();
          }}
          style={({ pressed }) => [
            styles.primaryBtn,
            isPerm ? styles.dangerBtn : styles.brandBtn,
            pressed && { opacity: 0.88 },
          ]}
        >
          <Text style={styles.primaryText}>
            {isFinal ? 'Yes, permanently block' : isPerm ? 'Continue to final check' : 'Yes, confirm'}
          </Text>
        </Pressable>
        <Pressable
          disabled={busy}
          onPress={onCancel}
          style={({ pressed }) => [styles.secondaryBtn, pressed && { backgroundColor: colors.bg }]}
        >
          <Text style={styles.secondaryText}>
            {isPerm ? 'Cancel — keep card unchanged' : 'Cancel'}
          </Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  badgeRow: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  badgeDanger: {
    backgroundColor: colors.dangerSoft,
  },
  badgeWarn: {
    backgroundColor: colors.warnSoft,
  },
  badgeText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.ink,
  },
  desc: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  table: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.md,
    gap: 6,
  },
  tRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  tHead: {
    color: colors.muted,
    fontWeight: '700',
    fontSize: 12,
  },
  tCell: {
    flex: 1,
    fontSize: 13.5,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  muted: {
    color: colors.muted,
  },
  buttons: {
    gap: 10,
    marginTop: spacing.lg,
  },
  primaryBtn: {
    height: 50,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBtn: {
    backgroundColor: colors.brand,
  },
  dangerBtn: {
    backgroundColor: colors.danger,
  },
  primaryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.ink,
    fontSize: 14.5,
    fontWeight: '600',
  },
});
