require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

# Nama pod harus "NilaHarapanLocationIntegrity": Capacitor CLI menurunkannya dari nama
# paket npm "@nila-harapan/location-integrity" saat membuat Podfile (`npx cap sync ios`).
Pod::Spec.new do |s|
  s.name = 'NilaHarapanLocationIntegrity'
  s.version = package['version']
  s.summary = package['description']
  s.license = { :type => package['license'] }
  s.homepage = 'https://capacitorjs.com/docs/plugins/ios'
  s.author = package['author']
  # Plugin dipakai sebagai pod lokal (:path) yang ditulis Capacitor CLI; source tidak diunduh.
  s.source = { :git => '', :tag => s.version.to_s }
  s.source_files = 'ios/Sources/**/*.{swift,h,m}'
  s.ios.deployment_target = '14.0'
  s.frameworks = 'CoreLocation'
  s.dependency 'Capacitor'
  s.swift_version = '5.9'
end
