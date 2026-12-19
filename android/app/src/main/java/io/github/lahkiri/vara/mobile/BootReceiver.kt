package io.github.lahkiri.vara.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** After the phone restarts, reconnect for notifications (if paired and notifications are on). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) InboxService.start(context)
    }
}
