package id.smksnilaharapan.location;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.CancellationSignal;
import androidx.annotation.Nullable;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name = "LocationIntegrity", permissions = {
  @Permission(alias = "location", strings = {
    Manifest.permission.ACCESS_FINE_LOCATION,
    Manifest.permission.ACCESS_COARSE_LOCATION
  })
})
public class LocationIntegrityPlugin extends Plugin {
  @PluginMethod
  public void getCurrentLocation(PluginCall call) {
    if (getPermissionState("location") != PermissionState.GRANTED) {
      requestPermissionForAlias("location", call, "locationPermissionCallback");
      return;
    }

    try {
      LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
      if (manager == null) {
        call.reject("Layanan lokasi Android tidak tersedia.");
        return;
      }

      String provider = chooseProvider(manager);
      if (provider == null) {
        call.reject("GPS dan lokasi jaringan sedang tidak tersedia. Aktifkan layanan lokasi lalu coba lagi.");
        return;
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        CancellationSignal cancellation = new CancellationSignal();
        manager.getCurrentLocation(provider, cancellation, getContext().getMainExecutor(), location -> {
          if (location == null && !LocationManager.NETWORK_PROVIDER.equals(provider)) {
            requestNetworkFallback(manager, call);
          } else {
            resolve(call, manager, location, provider);
          }
        });
      } else {
        Location location = freshestLastKnown(manager);
        resolve(call, manager, location, location == null ? "unknown" : location.getProvider());
      }
    } catch (SecurityException error) {
      call.reject("Izin lokasi belum diberikan. Izinkan akses lokasi presisi untuk presensi.", error);
    } catch (Exception error) {
      call.reject("Gagal memperoleh lokasi perangkat: " + error.getMessage(), error);
    }
  }

  @PermissionCallback
  private void locationPermissionCallback(PluginCall call) {
    getCurrentLocation(call);
  }

  @Nullable
  private String chooseProvider(LocationManager manager) {
    if (manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) return LocationManager.GPS_PROVIDER;
    if (manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) return LocationManager.NETWORK_PROVIDER;
    return null;
  }

  @Nullable
  private Location freshestLastKnown(LocationManager manager) {
    Location gps = null;
    Location network = null;
    try { gps = manager.getLastKnownLocation(LocationManager.GPS_PROVIDER); } catch (Exception ignored) { }
    try { network = manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER); } catch (Exception ignored) { }
    if (gps == null) return network;
    if (network == null) return gps;
    return gps.getTime() >= network.getTime() ? gps : network;
  }

  private void requestNetworkFallback(LocationManager manager, PluginCall call) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        manager.getCurrentLocation(LocationManager.NETWORK_PROVIDER, new CancellationSignal(), getContext().getMainExecutor(),
          location -> resolve(call, manager, location, LocationManager.NETWORK_PROVIDER));
      } else {
        resolve(call, manager, freshestLastKnown(manager), "last_known");
      }
    } catch (Exception error) {
      call.reject("GPS tidak memberikan lokasi dan lokasi jaringan gagal diperoleh.", error);
    }
  }

  private void resolve(PluginCall call, LocationManager manager, @Nullable Location location, String provider) {
    if (location == null) {
      call.reject("Lokasi perangkat belum tersedia. Aktifkan GPS dan coba lagi.");
      return;
    }
    if (System.currentTimeMillis() - location.getTime() > 120000L) {
      call.reject("Lokasi GPS yang diterima sudah kedaluwarsa. Aktifkan lokasi dan coba kembali.");
      return;
    }

    JSObject out = new JSObject();
    out.put("latitude", location.getLatitude());
    out.put("longitude", location.getLongitude());
    out.put("accuracy_m", (double) location.getAccuracy());
    out.put("provider", provider);
    out.put("timestamp", location.getTime());
    boolean mock = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
      ? location.isMock()
      : location.isFromMockProvider();
    out.put("isMock", mock);
    out.put("nativeMockSignal", true);

    try {
      Location network = manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
      if (network != null) {
        out.put("networkLatitude", network.getLatitude());
        out.put("networkLongitude", network.getLongitude());
        out.put("networkAccuracy", (double) network.getAccuracy());
        out.put("networkTimestamp", network.getTime());
      }
    } catch (SecurityException ignored) {
      // The primary location and native mock signal remain usable if network provider is unavailable.
    }
    call.resolve(out);
  }
}
