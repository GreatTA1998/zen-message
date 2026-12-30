import ExpoModulesCore
import Foundation
import Intents

public class ZenMessageIntentsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ZenMessageIntents")

    AsyncFunction("donateSentMessage") { (conversationId: String, displayName: String, isGroup: Bool) in
      let trimmedId = conversationId.trimmingCharacters(in: .whitespacesAndNewlines)
      let trimmedName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmedId.isEmpty else { return }
      let label = trimmedName.isEmpty ? trimmedId : trimmedName

      let handle = INPersonHandle(value: trimmedId, type: .unknown)
      let recipient = INPerson(
        personHandle: handle,
        nameComponents: nil,
        displayName: label,
        image: nil,
        contactIdentifier: nil,
        customIdentifier: trimmedId
      )

      let intent = INSendMessageIntent(
        recipients: [recipient],
        outgoingMessageType: .outgoingMessageText,
        content: nil,
        speakableGroupName: isGroup ? INSpeakableString(spokenPhrase: label) : nil,
        conversationIdentifier: trimmedId,
        serviceName: nil,
        sender: nil,
        attachments: nil
      )

      let interaction = INInteraction(intent: intent, response: nil)
      interaction.direction = .outgoing
      try await interaction.donate()
    }

    AsyncFunction("deleteConversationDonation") { (conversationId: String) in
      let trimmedId = conversationId.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmedId.isEmpty else { return }
      try await INInteraction.delete(with: trimmedId)
    }
  }
}
