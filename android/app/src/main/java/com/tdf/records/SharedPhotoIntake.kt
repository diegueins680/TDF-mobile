package com.tdf.records

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.io.File
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Receives images shared from other apps (ACTION_SEND / ACTION_SEND_MULTIPLE).
 *
 * The shared images are copied into a private cache folder named by a random
 * batch id, and the share intent is replaced by the internal link
 * `tdf://share-photos/<batch>?count=<n>`. JavaScript only ever receives the
 * batch id, so a link forged by a web page or another app cannot point the
 * upload screen at files this code did not copy itself.
 *
 * Copying runs on a worker thread: a slow or cloud-backed provider, or a
 * large batch, would otherwise freeze the activity (and delay a cold start)
 * long enough for an "app not responding" dialog. The activity starts at once
 * and receives the link on the main thread when the batch is ready.
 */
object SharedPhotoIntake {
  const val SHARE_CATEGORY = "com.tdf.records.category.ARTIST_PROFILE_PHOTOS"
  private const val SHORTCUT_ID = "artist-profile-photos"
  private const val CACHE_FOLDER = "shared-photos"
  private const val MAX_IMAGES = 30
  private const val MAX_IMAGE_BYTES = 40L * 1024 * 1024
  private const val BATCH_MAX_AGE_MS = 24L * 60 * 60 * 1000

  private class Batch(val directory: File, val link: Uri)

  // One worker: batches are copied in the order they were shared, and the
  // sweep of expired batches never runs while another copy is in progress.
  private val worker = Executors.newSingleThreadExecutor()
  private val mainThread = Handler(Looper.getMainLooper())

  /**
   * Returns the intent React Native should see now. An image share becomes the
   * plain launcher intent; `deliver` is called later, on the main thread, with
   * the internal link once the images are copied. Nothing is delivered when no
   * image could be copied or the activity is gone by then.
   */
  fun rewrite(activity: Activity, intent: Intent?, deliver: (Intent) -> Unit): Intent? {
    if (intent == null || !isImageShare(intent)) return intent
    val launcher = Intent(activity, MainActivity::class.java).setAction(Intent.ACTION_MAIN)
    // A share re-delivered from the recents list has already been handled and
    // its read grants are gone.
    if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return launcher

    val uris = try {
      sharedUris(intent)
    } catch (error: Exception) {
      emptyList()
    }
    if (uris.isEmpty()) return launcher

    val context = activity.applicationContext
    val owner = WeakReference(activity)
    worker.execute {
      val batch = copyBatch(context, uris) ?: return@execute
      mainThread.post {
        val target = owner.get()
        if (target == null || target.isFinishing || target.isDestroyed) {
          batch.directory.deleteRecursively()
        } else {
          deliver(Intent(Intent.ACTION_VIEW, batch.link).setClass(target, MainActivity::class.java))
        }
      }
    }
    return launcher
  }

  // Worker thread only.
  private fun copyBatch(context: Context, uris: List<Uri>): Batch? {
    return try {
      val root = File(context.cacheDir, CACHE_FOLDER)
      removeExpiredBatches(root)
      val batchId = UUID.randomUUID().toString()
      val batchDir = File(root, batchId)
      var copied = 0
      for (uri in uris) {
        if (copied >= MAX_IMAGES) break
        if (!isAcceptedSource(context, uri)) continue
        if (copyImage(context, uri, File(batchDir, copied.toString()))) copied += 1
      }
      if (copied == 0) {
        batchDir.deleteRecursively()
        null
      } else {
        Batch(batchDir, Uri.parse("tdf://share-photos/$batchId?count=$copied"))
      }
    } catch (error: Exception) {
      null
    }
  }

  /** Publishes the Direct Share target declared in res/xml/shortcuts.xml. */
  fun publishShareShortcut(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    try {
      val manager = context.getSystemService(ShortcutManager::class.java) ?: return
      val shortcut = ShortcutInfo.Builder(context, SHORTCUT_ID)
        .setShortLabel("Perfil de artista")
        .setLongLabel("Fotos a mi perfil de artista")
        .setIcon(Icon.createWithResource(context, R.mipmap.ic_launcher))
        .setCategories(setOf(SHARE_CATEGORY))
        .setLongLived(true)
        .setIntent(
          Intent(Intent.ACTION_VIEW, Uri.parse("tdf://share-photos"))
            .setClass(context, MainActivity::class.java)
        )
        .build()
      manager.addDynamicShortcuts(listOf(shortcut))
    } catch (error: Exception) {
      // Launchers may rate-limit or disable shortcuts; sharing through the
      // regular app entry still works.
    }
  }

  private fun isImageShare(intent: Intent): Boolean {
    val action = intent.action
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return false
    return intent.type?.startsWith("image/") == true
  }

  @Suppress("DEPRECATION")
  private fun sharedUris(intent: Intent): List<Uri> {
    val uris = LinkedHashSet<Uri>()
    if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
      intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it.filterNotNull()) }
    } else {
      intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.add(it) }
    }
    intent.clipData?.let { clip ->
      for (index in 0 until clip.itemCount) {
        clip.getItemAt(index)?.uri?.let { uris.add(it) }
      }
    }
    return uris.toList()
  }

  // Only another app's content provider is a valid source. File paths and this
  // app's own providers could expose private app files to the upload screen.
  private fun isAcceptedSource(context: Context, uri: Uri): Boolean {
    if (uri.scheme != "content") return false
    val authority = uri.authority ?: return false
    if (authority == context.packageName || authority.startsWith(context.packageName + ".")) return false
    return context.contentResolver.getType(uri)?.startsWith("image/") == true
  }

  private fun copyImage(context: Context, uri: Uri, target: File): Boolean {
    return try {
      target.parentFile?.mkdirs()
      var total = 0L
      var complete = false
      context.contentResolver.openInputStream(uri)?.use { input ->
        target.outputStream().use { output ->
          val buffer = ByteArray(64 * 1024)
          complete = true
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_IMAGE_BYTES) {
              complete = false
              break
            }
            output.write(buffer, 0, read)
          }
        }
      }
      if (!complete || total == 0L) {
        target.delete()
        false
      } else {
        true
      }
    } catch (error: Exception) {
      target.delete()
      false
    }
  }

  private fun removeExpiredBatches(root: File) {
    val cutoff = System.currentTimeMillis() - BATCH_MAX_AGE_MS
    root.listFiles()?.forEach { batch ->
      if (batch.lastModified() < cutoff) batch.deleteRecursively()
    }
  }
}
