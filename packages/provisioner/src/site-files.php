<?php
// Executed by PHP CLI as www-data in the selected container, never installed
// in the web root. All request data arrives on stdin, separate from the program.
const ROOT = '/var/www/html';
const MAX_FILE = 8 * 1024 * 1024;
const MAX_ITEMS = 5000;
const SYSTEM_FOLDERS = [ROOT . '/wp-content', ROOT . '/wp-admin', ROOT . '/wp-includes'];

function fail($message, $status = 400) {
    echo json_encode(['error' => $message, 'status' => $status]);
    exit;
}

function validName($name) {
    return $name !== '' && $name !== '.' && $name !== '..' && strlen($name) <= 255
        && !preg_match('/[\\\\\x00-\x1f\x7f]/', $name) && preg_match('//u', $name);
}

function kind($path) {
    if ($path === ROOT . '/wp-content/database' || is_link($path)) return 'blocked';
    if (is_dir($path)) return 'folder';
    if (is_file($path) && stat($path)['nlink'] === 1) return 'file';
    return 'blocked';
}

// Resolve each component, including destination parents. Only list may target
// the root. Never follow links, open special files or operate on the live DB.
function resolvePath($relative, $creating = false, $allowRoot = false) {
    if ($allowRoot && $relative === '') return ROOT;
    if (!is_string($relative) || strlen($relative) > 2048) fail('Invalid path.');
    $parts = explode('/', $relative);
    $path = ROOT;
    foreach ($parts as $index => $part) {
        if (!validName($part)) fail('Enter a valid name without dot segments or backslashes.');
        $path .= '/' . $part;
        $last = $index === count($parts) - 1;
        if ($path === ROOT . '/wp-content/database' || is_link($path)) fail('Protected path.', 403);
        if ($creating && $last) {
            if (file_exists($path)) fail('An item with that name already exists.', 409);
            return $path;
        }
        if (realpath($path) !== $path) fail('Item unavailable. Refresh the folder.', 404);
        $type = kind($path);
        if ($type === 'blocked' || (!$last && $type !== 'folder')) fail('Protected or invalid path.', 403);
    }
    return $path;
}

function childrenOf($dir) {
    $handle = opendir($dir);
    if (!$handle) fail('Cannot open this folder.', 403);
    while (($name = readdir($handle)) !== false) {
        if ($name !== '.' && $name !== '..') yield $name;
    }
    closedir($handle);
}

function listFolder($dir) {
    if (!is_dir($dir)) fail('Select a folder.');
    $items = [];
    foreach (childrenOf($dir) as $name) {
        if (count($items) >= MAX_ITEMS) fail('This folder exceeds the 5,000 item limit.', 413);
        $child = $dir . '/' . $name;
        $type = validName($name) ? kind($child) : 'blocked';
        $info = $type === 'blocked' ? false : lstat($child);
        $items[] = [
            'name' => $name, 'type' => $type,
            'protected' => $type === 'blocked' || in_array($child, SYSTEM_FOLDERS, true),
            'size' => $type === 'file' ? $info['size'] : null,
            'modified' => $info ? $info['mtime'] : null,
            'mode' => $info ? sprintf('%04o', $info['mode'] & 0777) : null,
        ];
    }
    return ['entries' => $items];
}

function readBytes($path) {
    if (!is_file($path)) fail('Select a file.');
    $bytes = file_get_contents($path, false, null, 0, MAX_FILE + 1);
    if ($bytes === false) fail('Cannot read this file.', 403);
    if (strlen($bytes) > MAX_FILE) fail('Files are limited to 8 MB.', 413);
    return $bytes;
}

function writeBytes($path, $bytes, $revision = null) {
    // New files use exclusive creation. For edits, replace only a complete
    // write, in the same directory, preserving permissions and checking for
    // changes made outside the editor.
    $editing = $revision !== null;
    $target = $editing ? dirname($path) . '/.wpl-' . bin2hex(random_bytes(16)) . '.tmp' : $path;
    $stream = fopen($target, 'xb');
    if (!$stream) fail('Cannot create file. Check permissions and name.', 409);
    $ok = fwrite($stream, $bytes) === strlen($bytes) && fflush($stream);
    fclose($stream);
    if (!$ok) {
        unlink($target);
        fail('Could not write the complete file.', 500);
    }
    if ($editing) {
        clearstatcache(true);
        if (kind($path) !== 'file' || filesize($path) > MAX_FILE || hash_file('sha256', $path) !== $revision) {
            unlink($target);
            fail('The file changed on disk. Download your edits before reopening it.', 409);
        }
        if (!chmod($target, fileperms($path) & 0777) || !rename($target, $path)) {
            unlink($target);
            fail('Cannot replace file. Check permissions.', 403);
        }
    }
    return ['revision' => hash('sha256', $bytes)];
}

// Preflight the entire tree before any destructive operation.
function collectTree($path, &$items, &$remaining, $depth = 0) {
    if (count($items) >= MAX_ITEMS || $depth > 64) fail('Folder tree is too large.', 413);
    $type = kind($path);
    if ($type === 'blocked' || realpath($path) !== $path) fail('Folder contains a protected item.', 403);
    $items[$path] = $type;
    if ($type === 'folder') {
        foreach (childrenOf($path) as $name) {
            if (!validName($name)) fail('Folder contains an unsupported name.');
            collectTree($path . '/' . $name, $items, $remaining, $depth + 1);
        }
    } elseif ($remaining !== null) {
        $remaining -= filesize($path);
        if ($remaining < 0) fail('Copies are limited to 8 MB total.', 413);
    }
}

function runAction($request) {
    $action = $request['action'] ?? '';
    $path = resolvePath($request['path'] ?? null, in_array($action, ['create', 'mkdir'], true), $action === 'list');
    switch ($action) {
        case 'list':
            return listFolder($path);
        case 'read':
            $bytes = readBytes($path);
            return ['data' => base64_encode($bytes), 'revision' => hash('sha256', $bytes)];
        case 'mkdir':
            if (!mkdir($path, 0755)) fail('Cannot create folder. Check permissions.', 403);
            break;
        case 'create':
        case 'save':
            if (!is_string($request['data'] ?? null)) fail('Missing file data.');
            $bytes = base64_decode($request['data'], true);
            if ($bytes === false || strlen($bytes) > MAX_FILE) fail('Invalid data or file larger than 8 MB.', 413);
            if ($action === 'create') return writeBytes($path, $bytes);
            if (!is_file($path) || !is_string($request['revision'] ?? null)) fail('Missing file revision.');
            return writeBytes($path, $bytes, $request['revision']);
        case 'move':
        case 'copy':
        case 'delete':
            if (in_array($path, SYSTEM_FOLDERS, true)) {
                fail('WordPress system folders are protected.', 403);
            }
            if ($action !== 'delete') {
                $dest = resolvePath($request['destination'] ?? null, true);
                if (strpos($dest, $path . '/') === 0) fail('Choose a destination outside this folder.');
            }
            if ($action === 'move') {
                if (!rename($path, $dest)) fail('Cannot move this item. Check permissions and mounted folders.', 409);
                break;
            }
            $items = [];
            $remaining = $action === 'copy' ? MAX_FILE : null;
            collectTree($path, $items, $remaining);
            if ($action === 'delete') {
                foreach (array_reverse($items, true) as $item => $type) {
                    if (!($type === 'folder' ? rmdir($item) : unlink($item))) fail('Deletion incomplete. Refresh the folder.', 403);
                }
            } else {
                foreach ($items as $item => $type) {
                    $target = $dest . substr($item, strlen($path));
                    if ($type === 'file') writeBytes($target, readBytes($item));
                    elseif (!mkdir($target, 0755)) fail('Copy incomplete. Refresh the folder.', 403);
                }
            }
            break;
        default:
            fail('Unsupported operation.');
    }
    return ['ok' => true];
}

stream_set_timeout(STDIN, 20);
$request = json_decode(fgets(STDIN, 12 * 1024 * 1024 + 1), true, 8);
if (!is_array($request)) fail('Invalid request.');
echo json_encode(runAction($request), JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_SLASHES);
