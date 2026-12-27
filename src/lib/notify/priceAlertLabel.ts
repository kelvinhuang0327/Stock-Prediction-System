const LABELS: Record<string, (target: number) => string> = {
    above: target => `價格高於 ${target}`,
    below: target => `價格低於 ${target}`,
    change_up: target => `漲幅超過 ${target}%`,
    change_down: target => `跌幅超過 ${target}%`,
};

/** The condition of a price alert in words. */
export function priceAlertLabel(type: string, target: number): string {
    return LABELS[type]?.(target) ?? `${type}: ${target}`;
}
