import { getErrorMessage } from '@/lib/error-utils';

import { NextResponse } from 'next/server';
import { toTaiwanDateIso } from '@/lib/market/twTradingCalendar';
import { deliverMessage, describeDeliveryFailure } from '@/lib/notify/NotificationDeliveryEngine';

export async function POST() {
    try {
        const result = await deliverMessage({
            kind: 'test',
            title: '🔔 System Test: Notification System is Online!',
            body: 'If you see this, this notification channel is working.',
            reportDate: toTaiwanDateIso(new Date()),
        });

        const failure = describeDeliveryFailure(result);
        if (failure === null) {
            return NextResponse.json({ success: true, message: 'Notification sent' });
        }
        return NextResponse.json({ success: false, message: `Notification failed: ${failure}` }, { status: 500 });
    } catch (error: unknown) {
        return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
    }
}
