<div align="center">

# Sofá On

**Várias telas ao mesmo tempo, chamada de voz e chat — tudo numa sala por código.**

Assistir junto, jogar junto, revisar código junto. Cada um transmite a própria tela,
todo mundo vê todas, e cada espectador escolhe se quer a grade ou uma tela em destaque.

[![Abrir no navegador](https://img.shields.io/badge/Abrir_no_navegador-sofaon.vercuno.com.br-155EEF?style=for-the-badge&logo=googlechrome&logoColor=white)](https://sofaon.vercuno.com.br/)

[![Windows](https://img.shields.io/badge/Windows_x64-Baixar_EXE-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/RafaelADSdev/transmitir/raw/main/downloads/Sofa-On-Windows-x64.exe)
[![Android](https://img.shields.io/badge/Android_10+-Baixar_APK-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/RafaelADSdev/transmitir/raw/main/downloads/Sofa-On-Android.apk)

![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61DAFB)
![LiveKit](https://img.shields.io/badge/LiveKit-WebRTC-ff5a1f)
![Rust](https://img.shields.io/badge/Rust-WebView2-000?logo=rust)
![Kotlin](https://img.shields.io/badge/Kotlin-MediaProjection-7F52FF?logo=kotlin&logoColor=white)
![Node](https://img.shields.io/badge/Node.js_24-339933?logo=nodedotjs&logoColor=white)

</div>

---

## ✨ O que ele faz

| | |
| --- | --- |
| 🔢 **Sala por código** | Crie uma sala temporária de 4 dígitos só com seu nome. Ao abrir um convite no navegador, o código já vem preenchido. |
| 🔒 **Sala permanente** | Com um perfil Google conectado, crie uma sala com nome, senha e código fixo de 6 dígitos. Quem recebe o código e a senha entra sem conta. |
| 🖥️ **Várias telas simultâneas** | Duas, três, cinco pessoas transmitindo ao mesmo tempo. Ninguém precisa “passar a vez”. |
| 🔲 **Telas divididas ou uma ampliada** | Todas as telas aparecem divididas no palco. Clique em uma para **ampliar só para você**, com as outras numa faixa embaixo — cada espectador escolhe a sua. |
| 🎛️ **Qualidade e áudio** | Presets Leve / HD / FPS alto, ajuste fino de resolução, FPS, taxa de bits, preferência (clareza/fluidez), codec VP8/H264 e qualidade do som da tela — aplicados ao vivo. |
| ⚙️ **Configurações de reprodução** | Em cada tela: ajuste, girar imagem, buffer de reprodução, bate-papo passando sobre a tela (tamanho, opacidade, velocidade, cores) e reconectar. |
| 🛋️ **Sofás e temas** | Os participantes ficam nos sofás. Alterne entre o tema claro (branco e azul) e o escuro (preto e roxo). |
| ✨ **Interface em movimento** | Entrada animada, sofás que reagem à chegada e à voz, e transições na conversa e nas telas. Respeita a preferência de movimento do sistema. |
| 🎙️ **Voz e câmera** | Microfone e câmera independentes da transmissão, com anel verde em quem está falando. Ligar/desligar a tela não derruba a conversa. |
| 🔊 **Som de cada tela no seu controle** | Na grade você ouve todas as telas; ao fixar uma, ouve só ela (como no Discord). Cada tela tem o próprio botão de silenciar. |
| 💬 **Chat e lista de pessoas** | Painel lateral com bate-papo (com aviso de mensagem nova) e quem está na sala, falando ou transmitindo. |
| 📱 **Windows, Android e navegador** | Todos entram na mesma sala. Para transmitir, use o navegador no PC, o EXE ou o APK nativo. |

## 📥 Baixar

| Plataforma | Arquivo | Observação |
| --- | --- | --- |
| 🌐 **Navegador** | [sofaon.vercuno.com.br](https://sofaon.vercuno.com.br/) | Chrome, Edge ou Opera no PC. Nada para instalar. |
| 🪟 **Windows 10/11 x64** | [`Sofa-On-Windows-x64.exe`](downloads/Sofa-On-Windows-x64.exe) | ~1 MB, usa o WebView2. Se o SmartScreen avisar, clique em **Mais informações → Executar assim mesmo** (o EXE não tem assinatura de código). |
| 🤖 **Android 10+** | [`Sofa-On-Android.apk`](downloads/Sofa-On-Android.apk) | Transmite a tela do celular com captura nativa. Pode ser instalado por cima do APK anterior do Piik Grupo. |

O [endereço anterior](https://grupo.srv1113578.stayx.cloud/) continua abrindo as mesmas salas. Convites e códigos funcionam nos dois endereços. Os instaladores de cada versão também ficam em [Releases](https://github.com/RafaelADSdev/transmitir/releases).

Confira a integridade com [`downloads/SHA256SUMS.txt`](downloads/SHA256SUMS.txt):

```powershell
Get-FileHash .\Sofa-On-Windows-x64.exe -Algorithm SHA256
```

## 🚀 Como usar em 30 segundos

1. **Abra** o site, o EXE ou o APK e digite seu nome.
2. Um de vocês clica em **Criar sala** e manda o código de 4 dígitos. No site ou no EXE, clique no código da sala para copiar o convite.
3. Escolha **Entrar com código**. Digite o código e, se for uma sala permanente, a senha. No navegador, o convite já preenche o código.
4. Clique em **Transmitir minha tela** (**Transmitir** na barra inferior do Android). Se outra pessoa também transmitir, as duas telas aparecem na grade.
5. Clique numa tela para ampliar; **Voltar à grade** para ver todas. **Microfone**, **Câmera** e **Qualidade e áudio** ficam logo abaixo do palco; o ⚙️ de cada tela abre as configurações de reprodução.

> 💡 **Dica de áudio:** no seletor do navegador, deixe marcada a opção de compartilhar o áudio.
> Se o Windows não suportar a captura de som só da janela, o Sofá On tenta de novo
> automaticamente com o som do sistema — o seletor pode abrir uma segunda vez; é só escolher a tela de novo.
> Use fone de ouvido para a voz da chamada não vazar no áudio da transmissão.

> 📱 **No Android**, ative **Incluir som do aparelho na voz** para mandar o som do app compartilhado.
> Funciona quando o app permite captura de áudio (alguns apps de streaming bloqueiam).

## Perfil com Google

Se o login estiver ativado, **Meu perfil** deixa você escolher a cor do nome e a cor do bonequinho separadamente. A foto aparece redonda, só no rosto. No Android, você pode ajustar as duas cores no app. O botão **Trocar foto no navegador** abre [sofaon.vercuno.com.br](https://sofaon.vercuno.com.br/). Na entrada, você escolhe se quer usar o perfil na sala.

Se já usa o Google no endereço anterior, entre com a mesma conta no novo endereço para acessar seu perfil e sua sala permanente.

No Android, toque em **Fazer login com o Google** e escolha a conta no seletor do aparelho. Use a mesma conta do navegador para abrir seu perfil e sua sala permanente. A sessão permanece no aparelho até sair da conta ou expirar.

No EXE, clique em **Entrar com Google** e escolha a conta no navegador padrão. Ao voltar ao Sofá On, o perfil e a sala permanente já estarão disponíveis. Para vincular pelo código, gere um em **Meu perfil → Conta → Vincular app do Windows** no site. Ele expira em cinco minutos e só pode ser usado uma vez.

Em **Meu perfil → Minha sala permanente**, escolha o nome e a senha da sua sala. No Android, o código de 6 dígitos aparece no início de **Meu perfil** depois de criar a sala, junto de **Copiar convite**. O dono entra pelo perfil sem digitar a senha. Os convidados podem participar com o código e a senha, mesmo quando o dono não estiver on-line. Compartilhe a senha separadamente do convite. Mudar o nome ou a senha mantém o código; a nova senha vale para novas entradas.

Para ativar a opção no servidor:

1. Na [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure um cliente OAuth do tipo **Aplicativo da Web** com público externo. Autorize `https://sofaon.vercuno.com.br/auth/google/callback` e `https://grupo.srv1113578.stayx.cloud/auth/google/callback`. A página pública de privacidade fica em `/privacidade.html`.
2. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env` do servidor. Veja [`.env.example`](.env.example). O segredo fica no servidor.
3. Para o login nativo, crie também um cliente OAuth do tipo **Android** no mesmo projeto, com o pacote `tv.piik.grupo` e o SHA-1 do certificado que assina o APK. Preencha `GOOGLE_ANDROID_CLIENT_ID` com esse ID. O [Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation) solicita um token para o cliente Web; o servidor valida a assinatura e uma tentativa de uso único.
4. Recrie apenas `web`: `docker compose -p piik-grupo --env-file .env -f deploy/compose.yaml up -d --build --no-deps web`.

O servidor segue o [fluxo OpenID Connect do Google](https://developers.google.com/identity/openid-connect/openid-connect#server-flow) com `openid profile`. O volume `profiles` guarda perfis, sessões e salas permanentes. A opção **Excluir perfil**, em **Conta**, apaga as cores, a foto e a sala permanente e encerra todas as sessões da conta. Sem as credenciais, a entrada por código e como visitante funciona normalmente.

## 🧠 Como funciona

```mermaid
flowchart LR
    subgraph Clientes
        W[🪟 EXE<br/>Rust + WebView2]
        B[🌐 Navegador<br/>React]
        A[🤖 APK<br/>Kotlin + LiveKit SDK]
    end
    S[🟢 server.mjs<br/>Express<br/>salas e tokens]
    L[(📡 LiveKit SFU<br/>áudio, vídeo e dados)]

    W -- carrega a interface --> S
    B -- cria/entra na sala --> S
    A -- cria/entra na sala --> S
    S -- token de curta duração --> B
    W <-- WebRTC --> L
    B <-- WebRTC --> L
    A <-- WebRTC --> L
```

- **`server.mjs`** admite participantes por código, emite tokens LiveKit de curta duração
  e limita requisições. Cada sala de mídia tem um ID próprio, então um token antigo não entra
  numa chamada futura que reutilize o mesmo código.
- **LiveKit** (SFU) distribui todas as telas, vozes e o chat. Cada um envia sua tela uma vez
  só e o servidor repassa — por isso várias transmissões cabem na mesma sala.
- **EXE** é uma janela nativa leve (Wry/Tao) que abre a interface web: atualizar o site já
  atualiza o app de Windows.
- **APK** usa o SDK LiveKit para Android com `MediaProjection` para capturar a tela do celular.

## 🛠️ Rodar e compilar

<details>
<summary><b>Servidor + interface web</b></summary>

Requer Node.js 24+.

```bash
npm ci
npm test
npm run build
```

Para testar localmente, suba um LiveKit de desenvolvimento:

```bash
livekit-server --dev --bind 127.0.0.1
```

Em outro terminal (credenciais de **teste** do modo dev):

```bash
LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret npm start
```

Abra `http://localhost:8093`.
</details>

<details>
<summary><b>Windows (EXE)</b></summary>

Requer Rust e o Windows SDK. Use o terminal de desenvolvimento do Visual Studio para que
o compilador de recursos `rc.exe` esteja no `PATH`, ou aponte `RC` para ele.

```powershell
cargo build --release --locked --manifest-path desktop/Cargo.toml
```

Por padrão o app abre `https://grupo.srv1113578.stayx.cloud/`. Para outro servidor:

```powershell
.\Sofa-On-Windows-x64.exe --server http://localhost:8093
```
</details>

<details>
<summary><b>Android (APK)</b></summary>

Requer JDK 17+ compatível com Gradle 9.3.1 e Android SDK 36.

```bash
gradle -p android :app:assembleDebug
# saída: android/app/build/outputs/apk/debug/app-debug.apk
```

Para apontar para outro servidor HTTPS: `-PpiikServer=https://seu-servidor/`.
No Windows, copie `android/` para um caminho sem acentos se o Gradle reclamar.

Para distribuir, gere `:app:assembleRelease` e assine o `app-release-unsigned.apk` com
`apksigner`. **Use sempre a mesma chave de lançamento**, senão o Android recusa a atualização.
</details>

<details>
<summary><b>Implantação com Docker</b></summary>

`deploy/compose.yaml` sobe a interface (`web`) e o LiveKit (`media`) atrás do Traefik.
Configure `LIVEKIT_API_SECRET` num `.env` **fora do repositório**. As credenciais Google são opcionais:

```bash
echo "LIVEKIT_API_SECRET=$(openssl rand -hex 32)" > .env
docker compose -p piik-grupo --env-file .env -f deploy/compose.yaml up -d --build
```

Ajuste o domínio, o IP público e as portas `7991/tcp` e `7992/udp` para o seu servidor.
</details>

## 📁 Estrutura

```
├── src/              Interface React (navegador e EXE)
├── server.mjs        API de salas e tokens (Express + livekit-server-sdk)
├── desktop/          App Windows em Rust (Wry/Tao + WebView2)
├── android/          App Android em Kotlin (LiveKit SDK + MediaProjection)
├── deploy/           Docker Compose e configuração do LiveKit
└── downloads/        EXE e APK prontos + SHA256SUMS.txt
```

## ❓ Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| “Não é possível ler a fonte selecionada” | O app já refaz o pedido com o som do sistema; escolha a tela de novo. Se continuar, desmarque o áudio no seletor ou feche apps que estejam usando o dispositivo de som. |
| Imagem chega, mas sem som | Confira se marcou o áudio no seletor. Em janela, marque “compartilhar áudio do sistema”. |
| Eco na chamada | Use fone de ouvido; a voz da chamada pode ser recapturada pelo som do sistema. |
| Android não instala | Habilite fontes desconhecidas. Se já tinha uma versão de outra assinatura, desinstale antes. |
| SmartScreen bloqueou o EXE | **Mais informações → Executar assim mesmo**. |

---

<div align="center">

Feito com ☕ por [@RafaelADSdev](https://github.com/RafaelADSdev)

</div>
