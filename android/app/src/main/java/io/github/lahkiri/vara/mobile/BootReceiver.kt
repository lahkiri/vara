package io.github.lahkiri.vara.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** After the phone restarts (or the app itself was updated), reconnect for notifications and re-arm the update watcher. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            InboxService.start(context)
            UpdateWatcher.schedule(context)
            // The phone's own VARA was stopped with the app: its sessions are there again without being asked for.
            context.app.keepLinux()
        }
    }
}
