package com.trayd.app.appinfo

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability

class TraydAppInfoModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName() = NAME

  override fun getConstants(): Map<String, Any> {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return mapOf(
      "version" to (info.versionName ?: "0"),
      "build" to info.longVersionCode.toString(),
    )
  }

  @ReactMethod
  fun checkStoreUpdate(promise: Promise) {
    try {
      AppUpdateManagerFactory.create(context).appUpdateInfo
        .addOnSuccessListener { info ->
          val available =
            info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
              info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("available", available)
              putString("build", info.availableVersionCode().toString())
            },
          )
        }
        .addOnFailureListener { promise.resolve(null) }
    } catch (e: Exception) {
      promise.resolve(null)
    }
  }

  companion object {
    const val NAME = "TraydAppInfo"
  }
}
