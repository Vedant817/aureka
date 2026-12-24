import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import { BottomSheet } from './BottomSheet';
import { colors, radius, spacing } from '../theme';
import type { OutcomeView } from '../types';

interface Props {
  outcome: OutcomeView | null;
  onDismiss: () => void;
}

export function ReceiptSheet({ outcome, onDismiss }: Props) {
  if (!outcome) return null;
  return (
    <BottomSheet visible onDismiss={onDismiss}>
      <View style={styles.row}>
        <ShieldCheck size={18} color={outcome.decision === 'DENY' ? colors.danger : colors.ok} />
        <Text style={styles.title}>Policy receipt</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.kv}>
          <Text style={styles.k}>Decision</Text>
          <Text style={styles.v}>{outcome.decision}</Text>
        </View>
        <View style={styles.kv}>
          <Text style={styles.k}>Rule</Text>
          <Text style={styles.v}>{outcome.ruleId}</Text>
        </View>
        <View style={styles.kv}>
          <Text style={styles.k}>Bank confirmed</Text>
          <Text style={styles.v}>{outcome.bankConfirmed ? 'Yes' : 'No'}</Text>
        </View>
        {outcome.citation ? (
          <View style={styles.kvCol}>
            <Text style={styles.k}>Source</Text>
            <Text style={styles.vSmall}>{outcome.citation}</Text>
          </View>
        ) : null}
        {outcome.asOf ? (
          <View style={styles.kv}>
            <Text style={styles.k}>Effective date</Text>
            <Text style={styles.v}>{outcome.asOf}</Text>
          </View>
        ) : null}
      </View>

      <Pressable onPress={onDismiss} style={styles.doneBtn}>
        <Text style={styles.doneText}>Close</Text>
      </Pressable>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.ink,
  },
  card: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 10,
  },
  kv: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  kvCol: {
    gap: 4,
  },
  k: {
    fontSize: 13,
    color: colors.muted,
  },
  v: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
    textAlign: 'right',
  },
  vSmall: {
    fontSize: 12.5,
    color: colors.ink,
    lineHeight: 18,
  },
  doneBtn: {
    marginTop: spacing.md,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14.5,
  },
});
