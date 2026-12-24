package io.github.lahkiri.vara.mobile

import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * This phone's own address on the network around it (Wi-Fi, a cable, or its own hotspot). The VARA inside the phone's
 * Linux cannot list the phone's networks (Android hides them there), so the app tells it which address to open.
 */
object LanAddress {
    /** Mobile data and VPNs: nobody else in the room is on them. */
    private val ELSEWHERE = Regex("^(rmnet|ccmni|pdp|ppp|tun|tap|wg|ipsec|clat|v4-|dummy|lo)")
    private val PRIVATE = Regex("^(10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.)")

    /** The best of (interface name, IPv4 address): Wi-Fi first, then a cable, then the phone's own hotspot. */
    fun pick(found: List<Pair<String, String>>): String? = found
        .filter { (name, ip) -> !ELSEWHERE.containsMatchIn(name) && PRIVATE.containsMatchIn(ip) }
        .minByOrNull { (name, _) -> if (name.startsWith("wlan")) 0 else if (name.startsWith("eth")) 1 else 2 }
        ?.second

    fun now(): String? = pick(
        runCatching {
            NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }.flatMap { n ->
                n.inetAddresses.toList().filterIsInstance<Inet4Address>().mapNotNull { a -> a.hostAddress?.let { n.name to it } }
            }
        }.getOrDefault(emptyList()),
    )
}
