<?php

function parse_user_agent($userAgent = null) {
    if (!$userAgent) {
        $userAgent = $_SERVER['HTTP_USER_AGENT'] ?? '';
    }

    $os = 'Unknown OS';
    $deviceType = 'Desktop';
    $browser = 'Unknown Browser';

    // 1. Detect OS & Device
    if (preg_match('/iPhone/i', $userAgent)) {
        $os = 'iOS (iPhone)';
        $deviceType = 'Mobile';
    } elseif (preg_match('/iPad/i', $userAgent)) {
        $os = 'iPadOS (iPad)';
        $deviceType = 'Tablet';
    } elseif (preg_match('/Android/i', $userAgent)) {
        if (preg_match('/Mobile/i', $userAgent)) {
            $os = 'Android';
            $deviceType = 'Mobile';
        } else {
            $os = 'Android (Tablet)';
            $deviceType = 'Tablet';
        }
    } elseif (preg_match('/Windows NT 10\.0/i', $userAgent)) {
        $os = 'Windows 10/11';
    } elseif (preg_match('/Windows NT 6\.3/i', $userAgent)) {
        $os = 'Windows 8.1';
    } elseif (preg_match('/Windows NT 6\.2/i', $userAgent)) {
        $os = 'Windows 8';
    } elseif (preg_match('/Windows NT 6\.1/i', $userAgent)) {
        $os = 'Windows 7';
    } elseif (preg_match('/Macintosh|Mac OS X/i', $userAgent)) {
        $os = 'macOS';
    } elseif (preg_match('/Linux/i', $userAgent)) {
        $os = 'Linux';
    }

    // 2. Detect Browser
    if (preg_match('/Edg\/([0-9\.]+)/i', $userAgent, $m)) {
        $browser = 'Microsoft Edge ' . explode('.', $m[1])[0];
    } elseif (preg_match('/OPR\/([0-9\.]+)/i', $userAgent, $m)) {
        $browser = 'Opera ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Chrome\/([0-9\.]+)/i', $userAgent, $m)) {
        $browser = 'Chrome ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Firefox\/([0-9\.]+)/i', $userAgent, $m)) {
        $browser = 'Firefox ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Version\/([0-9\.]+).*Safari/i', $userAgent, $m)) {
        $browser = 'Safari ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Safari\/([0-9\.]+)/i', $userAgent)) {
        $browser = 'Safari';
    }

    return [
        'browser' => $browser,
        'os' => $os,
        'device_type' => $deviceType
    ];
}

function get_client_ip() {
    $keys = [
        'HTTP_CLIENT_IP',
        'HTTP_X_FORWARDED_FOR',
        'HTTP_X_FORWARDED',
        'HTTP_X_CLUSTER_CLIENT_IP',
        'HTTP_FORWARDED_FOR',
        'HTTP_FORWARDED',
        'REMOTE_ADDR'
    ];

    foreach ($keys as $key) {
        if (!empty($_SERVER[$key])) {
            foreach (explode(',', $_SERVER[$key]) as $ip) {
                $ip = trim($ip);
                if (filter_var($ip, FILTER_VALIDATE_IP)) {
                    return $ip;
                }
            }
        }
    }

    return $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
}

