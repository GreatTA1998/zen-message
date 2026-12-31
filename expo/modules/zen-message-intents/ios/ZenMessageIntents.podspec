Pod::Spec.new do |s|
  s.name           = 'ZenMessageIntents'
  s.version        = '1.0.0'
  s.summary        = 'Donate INSendMessageIntent for iOS share sheet chat suggestions'
  s.description    = 'Minimal local Expo module that donates INSendMessageIntent when a Zen Message chat message is sent.'
  s.author         = 'Elton Lin'
  s.homepage       = 'https://github.com/GreatTA1998/zen-message'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'Intents'
  s.source_files   = '**/*.swift'
end
