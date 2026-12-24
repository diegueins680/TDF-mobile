import fs from 'fs';
import path from 'path';

// Release builds compile the committed android/ project, so the share target
// has to be declared there (app.config.ts only feeds a prebuild).
const read = (file: string) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('Android share target for artist profile photos', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');

  it('offers the app for one or many shared images', () => {
    const filter = manifest.split('<intent-filter').find((block) => block.includes('android.intent.action.SEND"'));
    expect(filter).toBeDefined();
    expect(filter).toContain('android.intent.action.SEND_MULTIPLE');
    expect(filter).toContain('android.intent.category.DEFAULT');
    expect(filter).toContain('android:mimeType="image/*"');
    expect(filter).not.toContain('autoVerify');
    const config = read('app.config.ts');
    expect(config).toContain("{ action: 'SEND', category: ['DEFAULT'], data: [{ mimeType: 'image/*' }] }");
    expect(config).toContain("{ action: 'SEND_MULTIPLE', category: ['DEFAULT'], data: [{ mimeType: 'image/*' }] }");
  });

  it('publishes a Direct Share target whose category matches the native shortcut', () => {
    expect(manifest).toContain('<meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts"/>');
    const shortcuts = read('android/app/src/main/res/xml/shortcuts.xml');
    const intake = read('android/app/src/main/java/com/tdf/records/SharedPhotoIntake.kt');
    const category = /SHARE_CATEGORY = "([^"]+)"/.exec(intake)?.[1];
    expect(category).toBeTruthy();
    expect(shortcuts).toContain(`<category android:name="${category}"/>`);
    expect(shortcuts).toContain('android:targetClass="com.tdf.records.MainActivity"');
    expect(read('android/app/src/main/java/com/tdf/records/MainApplication.kt')).toContain('SharedPhotoIntake.publishShareShortcut(this)');
  });

  it('hands JavaScript only a batch id and refuses private sources', () => {
    const intake = read('android/app/src/main/java/com/tdf/records/SharedPhotoIntake.kt');
    expect(intake).toContain('tdf://share-photos/$batchId?count=$copied');
    expect(intake).toContain('if (uri.scheme != "content") return false');
    expect(intake).toContain('authority.startsWith(context.packageName + ".")');
    const activity = read('android/app/src/main/java/com/tdf/records/MainActivity.kt');
    expect(activity).toContain('intent = SharedPhotoIntake.rewrite(this, intent, ::deliverSharedPhotos)');
    expect(activity).toContain('override fun onNewIntent(intent: Intent)');
  });

  it('copies shared images on a worker and delivers the link on the main thread', () => {
    const intake = read('android/app/src/main/java/com/tdf/records/SharedPhotoIntake.kt');
    const rewrite = intake.slice(intake.indexOf('fun rewrite('), intake.indexOf('private fun copyBatch('));
    // The activity thread only reads the intent; providers are opened by the worker.
    expect(rewrite).toContain('worker.execute {');
    expect(rewrite).toContain('mainThread.post {');
    expect(rewrite).not.toContain('copyImage(');
    expect(rewrite).not.toContain('isAcceptedSource(');
    expect(rewrite).not.toContain('contentResolver');
    expect(rewrite.indexOf('copyBatch(')).toBeGreaterThan(rewrite.indexOf('worker.execute {'));
    // A batch nobody can receive is removed instead of waiting for the daily sweep.
    expect(rewrite).toContain('target.isFinishing || target.isDestroyed');
    expect(rewrite).toContain('batch.directory.deleteRecursively()');
    const activity = read('android/app/src/main/java/com/tdf/records/MainActivity.kt');
    const deliver = activity.slice(activity.indexOf('private fun deliverSharedPhotos('));
    expect(deliver).toContain('setIntent(link)');
    expect(deliver).toContain('super.onNewIntent(link)');
  });
});
