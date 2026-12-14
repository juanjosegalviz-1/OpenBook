using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace OpenBookSetup
{
    internal sealed class Options
    {
        public bool Silent;
        public bool Uninstall;
        public bool Help;
        public bool SinAccesos;
        public bool NoIniciar;
        public string Destino;
        public string Perfil;

        public static bool TryParse(string[] args, out Options options, out string error)
        {
            options = new Options();
            error = null;
            for (int i = 0; i < args.Length; i++)
            {
                string raw = args[i] ?? "";
                string a = raw.Trim();
                if (a.Length == 0) continue;

                string key = a;
                string value = null;
                int eq = a.IndexOf('=');
                if (eq > 0 && a.StartsWith("-") || (eq > 0 && a.StartsWith("/")))
                {
                    key = a.Substring(0, eq);
                    value = a.Substring(eq + 1);
                }
                string k = key.ToLowerInvariant().Replace("_", "-");

                if (k == "/s" || k == "-s" || k == "--silent" || k == "/silencioso" || k == "--silencioso" || k == "/q")
                {
                    options.Silent = true;
                }
                else if (k == "/desinstalar" || k == "-desinstalar" || k == "--desinstalar")
                {
                    options.Uninstall = true;
                }
                else if (k == "/sinaccesos" || k == "/sin-accesos" || k == "-sinaccesos" || k == "--sin-accesos" || k == "--sinaccesos")
                {
                    options.SinAccesos = true;
                }
                else if (k == "/noiniciar" || k == "/no-iniciar" || k == "-noiniciar" || k == "--no-iniciar" || k == "--noiniciar")
                {
                    options.NoIniciar = true;
                }
                else if (k == "/?" || k == "-h" || k == "/h" || k == "/help" || k == "--help" || k == "/ayuda" || k == "--ayuda" || k == "-ayuda")
                {
                    options.Help = true;
                }
                else if (k == "/d" || k == "-d" || k == "/destino" || k == "-destino" || k == "--destino")
                {
                    if (value == null)
                    {
                        if (i + 1 >= args.Length) { error = "Falta la carpeta después de " + key + "."; return false; }
                        value = args[++i];
                    }
                    if (string.IsNullOrWhiteSpace(value)) { error = "La carpeta de destino no puede estar vacía."; return false; }
                    options.Destino = CleanPath(value);
                }
                else if (k == "/perfil" || k == "-perfil" || k == "--perfil")
                {
                    if (value == null)
                    {
                        if (i + 1 >= args.Length) { error = "Falta la carpeta después de " + key + "."; return false; }
                        value = args[++i];
                    }
                    if (string.IsNullOrWhiteSpace(value)) { error = "La carpeta de perfil no puede estar vacía."; return false; }
                    options.Perfil = CleanPath(value);
                }
                else
                {
                    error = "Opción no reconocida: " + raw;
                    return false;
                }
            }
            return true;
        }

        private static string CleanPath(string value)
        {
            string expanded = Environment.ExpandEnvironmentVariables(value.Trim().Trim('"'));
            if (expanded.EndsWith("\\") && expanded.Length > 3) expanded = expanded.TrimEnd('\\');
            if (expanded.Contains("\"")) throw new ArgumentException("La ruta no puede contener comillas dobles.");
            return expanded;
        }
    }

    internal sealed class RunResult
    {
        public int ExitCode;
        public bool Ok;
        public string Action = "";
        public string Message = "";
        public string Destino = "";
        public string Perfil = "";
        public string Version = "";
        public string VersionAnterior = "";
        public bool Iniciado;
        public List<string> Avisos = new List<string>();
        public string StdOut = "";
        public string StdErr = "";
    }

    internal sealed class InstallForm : Form
    {
        public bool SinAccesos { get { return !chkMenu.Checked; } }
        public bool NoIniciar { get { return !chkAbrir.Checked; } }

        private CheckBox chkMenu;
        private CheckBox chkAbrir;

        public InstallForm(Options options)
        {
            string destino = string.IsNullOrEmpty(options.Destino) ? Program.GetDefaultDestino() : options.Destino;
            string versionInstalada = Program.GetInstalledVersion(destino);
            bool actualizar = versionInstalada.Length > 0;

            Text = actualizar ? "Actualizar OpenBook" : "Instalar OpenBook";
            Font = new Font("Segoe UI", 9F);
            AutoScaleMode = AutoScaleMode.Font;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(600, 452);
            BackColor = Color.White;

            Panel cabecera = new Panel();
            cabecera.Location = new Point(0, 0);
            cabecera.Size = new Size(600, 82);
            cabecera.BackColor = Color.FromArgb(36, 72, 49);
            Controls.Add(cabecera);

            Label tituloMarca = new Label();
            tituloMarca.Text = "OpenBook";
            tituloMarca.Font = new Font("Segoe UI", 21F, FontStyle.Bold);
            tituloMarca.ForeColor = Color.White;
            tituloMarca.AutoSize = true;
            tituloMarca.Location = new Point(22, 12);
            cabecera.Controls.Add(tituloMarca);

            Label subtituloMarca = new Label();
            subtituloMarca.Text = "Instalador para este usuario  ·  No requiere administrador";
            subtituloMarca.Font = new Font("Segoe UI", 9.5F);
            subtituloMarca.ForeColor = Color.FromArgb(225, 236, 226);
            subtituloMarca.AutoSize = true;
            subtituloMarca.Location = new Point(26, 52);
            cabecera.Controls.Add(subtituloMarca);

            Label titulo = new Label();
            titulo.Text = actualizar ? "Actualizar OpenBook" : "Instalar OpenBook";
            titulo.Font = new Font("Segoe UI", 13F, FontStyle.Bold);
            titulo.ForeColor = Color.FromArgb(32, 40, 34);
            titulo.AutoSize = true;
            titulo.Location = new Point(24, 97);
            Controls.Add(titulo);

            Label descripcion = new Label();
            descripcion.Location = new Point(24, 129);
            descripcion.Size = new Size(552, 42);
            descripcion.ForeColor = Color.FromArgb(50, 56, 52);
            if (actualizar)
            {
                descripcion.Text = "Se actualizará OpenBook " + versionInstalada + " en esta carpeta. Solo se reemplazan los archivos de la aplicación; tu perfil, tus libros y tus apuntes se conservan.";
            }
            else
            {
                descripcion.Text = "Se instalará una copia independiente de OpenBook " + BuildInfo.Version + " en una carpeta propia de tu usuario. No se necesita administrador.";
            }
            Controls.Add(descripcion);

            Label rutaTitulo = new Label();
            rutaTitulo.Text = "Carpeta de instalación";
            rutaTitulo.Font = new Font("Segoe UI", 9F, FontStyle.Bold);
            rutaTitulo.AutoSize = true;
            rutaTitulo.Location = new Point(24, 180);
            Controls.Add(rutaTitulo);

            TextBox ruta = new TextBox();
            ruta.Text = destino;
            ruta.ReadOnly = true;
            ruta.Location = new Point(24, 201);
            ruta.Size = new Size(552, 24);
            ruta.BackColor = Color.FromArgb(246, 247, 244);
            Controls.Add(ruta);

            Label datos = new Label();
            datos.Location = new Point(24, 238);
            datos.Size = new Size(552, 64);
            datos.ForeColor = Color.FromArgb(50, 56, 52);
            datos.Text = "• No modifica tu perfil habitual de Chrome o Edge: OpenBook usa un perfil de navegador propio.\r\n" +
                          "• Los libros, apuntes y ajustes se guardan aparte y no se borran al actualizar ni al desinstalar.\r\n" +
                          "• No se crean iconos en el Escritorio ni se reemplazan accesos directos existentes.";
            Controls.Add(datos);

            Label migracion = new Label();
            migracion.Location = new Point(24, 307);
            migracion.Size = new Size(552, 46);
            migracion.ForeColor = Color.FromArgb(138, 75, 8);
            migracion.Text = "¿Ya usabas OpenBook desde otra carpeta o perfil? Antes de cambiar de ruta, ábrelo como siempre y pulsa «Vincular carpeta» para guardar una copia. Después podrás restaurarla con la misma opción (ver INSTALACION-WINDOWS.md).";
            Controls.Add(migracion);

            chkMenu = new CheckBox();
            chkMenu.Text = "Crear accesos en el Menú Inicio (no reemplaza accesos directos ajenos)";
            chkMenu.Location = new Point(24, 360);
            chkMenu.Size = new Size(552, 22);
            chkMenu.Checked = !options.SinAccesos;
            Controls.Add(chkMenu);

            chkAbrir = new CheckBox();
            chkAbrir.Text = "Abrir OpenBook al terminar";
            chkAbrir.Location = new Point(24, 384);
            chkAbrir.Size = new Size(552, 22);
            chkAbrir.Checked = !options.NoIniciar;
            Controls.Add(chkAbrir);

            Button instalar = new Button();
            instalar.Text = actualizar ? "Actualizar" : "Instalar";
            instalar.Location = new Point(378, 414);
            instalar.Size = new Size(98, 30);
            instalar.DialogResult = DialogResult.OK;
            Controls.Add(instalar);

            Button cancelar = new Button();
            cancelar.Text = "Cancelar";
            cancelar.Location = new Point(482, 414);
            cancelar.Size = new Size(94, 30);
            cancelar.DialogResult = DialogResult.Cancel;
            Controls.Add(cancelar);

            AcceptButton = instalar;
            CancelButton = cancelar;
            Shown += delegate { instalar.Focus(); };
        }
    }

    internal sealed class ProgressForm : Form
    {
        public ProgressForm(string texto)
        {
            Text = "OpenBook";
            Font = new Font("Segoe UI", 9.5F);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            ControlBox = false;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(410, 104);
            BackColor = Color.White;

            Label etiqueta = new Label();
            etiqueta.Text = texto;
            etiqueta.AutoSize = true;
            etiqueta.Location = new Point(20, 18);
            Controls.Add(etiqueta);

            ProgressBar barra = new ProgressBar();
            barra.Style = ProgressBarStyle.Marquee;
            barra.MarqueeAnimationSpeed = 30;
            barra.Location = new Point(20, 52);
            barra.Size = new Size(370, 24);
            Controls.Add(barra);
        }
    }

    internal static class Program
    {
        private const string ResourceName = "OpenBook.payload.zip";

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            Options options;
            string parseError;
            bool wantsSilent = false;
            foreach (string raw in args)
            {
                string t = (raw ?? "").Trim().ToLowerInvariant();
                if (t == "/s" || t == "-s" || t.StartsWith("--silent") || t == "/silencioso" || t == "--silencioso" || t == "/q") wantsSilent = true;
            }
            try
            {
                if (!Options.TryParse(args, out options, out parseError))
                {
                    if (!wantsSilent) MessageBox.Show(parseError + "\r\n\r\nUsa /? para ver las opciones.", "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return 2;
                }
            }
            catch (Exception ex)
            {
                if (!wantsSilent) MessageBox.Show(ex.Message, "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 2;
            }

            if (options.Help)
            {
                string ayuda = "OpenBook Setup " + BuildInfo.Version + "\r\n\r\n" +
                    "Uso para este usuario (sin administrador):\r\n" +
                    "  OpenBook-Setup-" + BuildInfo.Version + ".exe\r\n\r\n" +
                    "Opciones:\r\n" +
                    "  /S                    Instalación silenciosa, sin ventanas.\r\n" +
                    "  /D=<carpeta>          Carpeta de la aplicación (por defecto %LOCALAPPDATA%\\OpenBook\\App).\r\n" +
                    "  /Perfil=<carpeta>     Perfil de navegador propio (por defecto %LOCALAPPDATA%\\OpenBook\\PerfilNavegador).\r\n" +
                    "  /SinAccesos           No crear accesos directos en el Menú Inicio.\r\n" +
                    "  /NoIniciar            No abrir OpenBook al terminar.\r\n" +
                    "  /Desinstalar          Desinstalar (conserva el perfil, la biblioteca y las copias datos-openbook).\r\n" +
                    "  /?                    Mostrar esta ayuda.\r\n\r\n" +
                    "Antes de cambiar de ruta o de perfil, guarda una copia con «Vincular carpeta».\r\n" +
                    "Guía completa: INSTALACION-WINDOWS.md";
                MessageBox.Show(ayuda, "OpenBook Setup", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }

            bool mutexOwned = false;
            Mutex mutex = null;
            try
            {
                mutex = new Mutex(false, "Local\\OpenBookSetup");
                try { mutexOwned = mutex.WaitOne(0); }
                catch (AbandonedMutexException) { mutexOwned = true; }
                if (!mutexOwned)
                {
                    if (!options.Silent) MessageBox.Show("Ya hay otra instalación o desinstalación de OpenBook en curso. Espera a que termine y vuelve a intentarlo.", "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 3;
                }
                return Run(options);
            }
            catch (Exception ex)
            {
                if (!options.Silent) MessageBox.Show("No se pudo completar la operación:\r\n\r\n" + ex.Message, "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Error);
                else Console.Error.WriteLine("OpenBook Setup: " + ex.ToString());
                return 1;
            }
            finally
            {
                if (mutex != null)
                {
                    if (mutexOwned) { try { mutex.ReleaseMutex(); } catch { } }
                    mutex.Close();
                }
            }
        }

        private static int Run(Options options)
        {
            bool silent = options.Silent;
            string destinoMostrado = string.IsNullOrEmpty(options.Destino) ? GetDefaultDestino() : options.Destino;

            if (options.Uninstall && !silent)
            {
                string pregunta = "¿Desinstalar OpenBook de '" + destinoMostrado + "'?\r\n\r\n" +
                    "Se quitarán la aplicación y los accesos directos creados por este instalador. " +
                    "NO se borrará tu perfil de navegador, ni tu biblioteca, ni las copias datos-openbook.";
                DialogResult r = MessageBox.Show(pregunta, "Desinstalar OpenBook", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
                if (r != DialogResult.Yes) return 0;
            }

            if (!options.Uninstall && !silent)
            {
                using (InstallForm formulario = new InstallForm(options))
                {
                    if (formulario.ShowDialog() != DialogResult.OK) return 0;
                    options.SinAccesos = formulario.SinAccesos;
                    options.NoIniciar = formulario.NoIniciar;
                }
            }

            string trabajo = Path.Combine(Path.GetTempPath(), "OpenBookSetup-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(trabajo);
            try
            {
                string zip = Path.Combine(trabajo, "payload.zip");
                ExtraerRecurso(zip);
                string paquete = Path.Combine(trabajo, "paquete");
                Directory.CreateDirectory(paquete);
                ExtraerZipSeguro(zip, paquete);
                if (!File.Exists(Path.Combine(paquete, "instalar.ps1")))
                {
                    throw new InvalidDataException("El paquete incrustado no contiene instalar.ps1.");
                }

                string archivoResultado = Path.Combine(trabajo, "resultado.json");
                RunResult resultado = null;
                string textoProgreso = options.Uninstall ? "Desinstalando OpenBook…" : "Instalando OpenBook…";

                if (silent)
                {
                    resultado = EjecutarInstalador(paquete, options, archivoResultado);
                }
                else
                {
                    using (ProgressForm progreso = new ProgressForm(textoProgreso))
                    {
                        progreso.Show();
                        progreso.Refresh();
                        Application.DoEvents();
                        Task<RunResult> tarea = Task.Run(() => EjecutarInstalador(paquete, options, archivoResultado));
                        while (!tarea.IsCompleted)
                        {
                            Application.DoEvents();
                            Thread.Sleep(20);
                        }
                        progreso.Close();
                        if (tarea.IsFaulted)
                        {
                            throw tarea.Exception.GetBaseException();
                        }
                        resultado = tarea.Result;
                    }
                }

                bool correcto = resultado.ExitCode == 0 && resultado.Ok;
                if (!silent)
                {
                    if (correcto) MostrarExito(resultado, options.Uninstall);
                    else MostrarError(resultado);
                }
                else if (!correcto)
                {
                    Console.Error.WriteLine("OpenBook Setup: " + (string.IsNullOrEmpty(resultado.Message) ? "la operación no se pudo completar." : resultado.Message));
                    if (!string.IsNullOrWhiteSpace(resultado.StdErr)) Console.Error.WriteLine(resultado.StdErr.Trim());
                }
                return correcto ? 0 : (resultado.ExitCode != 0 ? resultado.ExitCode : 1);
            }
            finally
            {
                try { if (Directory.Exists(trabajo)) Directory.Delete(trabajo, true); } catch { }
            }
        }

        private static void MostrarExito(RunResult r, bool desinstalar)
        {
            StringBuilder sb = new StringBuilder();
            if (desinstalar || r.Action == "desinstalar")
            {
                sb.AppendLine("OpenBook se desinstaló correctamente.");
                sb.AppendLine();
                sb.AppendLine("Se conservaron tu perfil de navegador y todos tus datos:");
                if (r.Perfil.Length > 0) sb.AppendLine("  " + r.Perfil);
            }
            else
            {
                bool actualizar = r.Action == "actualizar";
                sb.AppendLine("OpenBook " + r.Version + (actualizar ? " se actualizó correctamente." : " se instaló correctamente."));
                sb.AppendLine();
                if (r.Destino.Length > 0) sb.AppendLine("Aplicación: " + r.Destino);
                if (r.Perfil.Length > 0) sb.AppendLine("Perfil y datos: " + r.Perfil);
                sb.AppendLine();
                if (r.Iniciado) sb.AppendLine("OpenBook se abrió en tu navegador con su perfil propio.");
                sb.AppendLine("La biblioteca y el perfil no se borran al actualizar ni al desinstalar.");
                sb.AppendLine("Puedes volver a abrirlo desde el Menú Inicio o con Iniciar-OpenBook.ps1.");
                sb.AppendLine();
                sb.AppendLine("¿Ya tenías una biblioteca anterior? Consulta INSTALACION-WINDOWS.md para restaurarla con «Vincular carpeta».");
            }
            if (r.Avisos.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("Avisos:");
                foreach (string aviso in r.Avisos) sb.AppendLine("• " + aviso);
            }
            MessageBox.Show(sb.ToString().TrimEnd(), "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private static void MostrarError(RunResult r)
        {
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("No se pudo completar la operación.");
            if (!string.IsNullOrWhiteSpace(r.Message)) { sb.AppendLine(); sb.AppendLine(r.Message); }
            if (!string.IsNullOrWhiteSpace(r.StdErr)) { sb.AppendLine(); sb.AppendLine(r.StdErr.Trim()); }
            if (r.Avisos.Count > 0)
            {
                sb.AppendLine();
                foreach (string aviso in r.Avisos) sb.AppendLine("• " + aviso);
            }
            string texto = sb.ToString().Trim();
            if (texto.Length > 1800) texto = texto.Substring(0, 1800) + "…";
            MessageBox.Show(texto, "OpenBook", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        private static void ExtraerRecurso(string destinoZip)
        {
            using (Stream recurso = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName))
            {
                if (recurso == null) throw new InvalidDataException("No se encontró el paquete incrustado de OpenBook.");
                using (FileStream fs = new FileStream(destinoZip, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    recurso.CopyTo(fs);
                }
            }
            string hash = "";
            using (SHA256 sha = SHA256.Create())
            using (FileStream fs = File.OpenRead(destinoZip))
            {
                hash = BitConverter.ToString(sha.ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
            }
            if (!hash.Equals(BuildInfo.PayloadSha256, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("El paquete incrustado del instalador está dañado (SHA-256 no coincide).");
            }
        }

        private static void ExtraerZipSeguro(string zip, string destino)
        {
            string raiz = Path.GetFullPath(destino).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            using (ZipArchive archivo = ZipFile.OpenRead(zip))
            {
                foreach (ZipArchiveEntry entrada in archivo.Entries)
                {
                    string nombre = entrada.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string ruta = Path.GetFullPath(Path.Combine(destino, nombre));
                    if (!ruta.StartsWith(raiz, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidDataException("Entrada no segura en el paquete: " + entrada.FullName);
                    }
                    if (entrada.FullName.EndsWith("/") || entrada.FullName.EndsWith("\\") || entrada.Name.Length == 0)
                    {
                        Directory.CreateDirectory(ruta);
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(ruta));
                        entrada.ExtractToFile(ruta, true);
                    }
                }
            }
        }

        private static string Comillas(string valor)
        {
            if (valor == null) valor = "";
            StringBuilder sb = new StringBuilder();
            sb.Append('"');
            int barras = 0;
            foreach (char c in valor)
            {
                if (c == '\\') { barras++; }
                else if (c == '"')
                {
                    sb.Append('\\', barras * 2 + 1);
                    sb.Append('"');
                    barras = 0;
                }
                else
                {
                    if (barras > 0) { sb.Append('\\', barras); barras = 0; }
                    sb.Append(c);
                }
            }
            if (barras > 0) sb.Append('\\', barras * 2);
            sb.Append('"');
            return sb.ToString();
        }

        private static RunResult EjecutarInstalador(string paquete, Options options, string archivoResultado)
        {
            string sys = Environment.GetEnvironmentVariable("SystemRoot");
            if (string.IsNullOrEmpty(sys)) sys = @"C:\Windows";
            string ps = Path.Combine(sys, @"System32\WindowsPowerShell\v1.0\powershell.exe");
            if (!File.Exists(ps)) ps = "powershell.exe";

            StringBuilder argumentos = new StringBuilder();
            argumentos.Append("-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ");
            argumentos.Append(Comillas(Path.Combine(paquete, "instalar.ps1")));
            argumentos.Append(" -DesdePaquete ").Append(Comillas(paquete));
            if (options.Uninstall) argumentos.Append(" -Desinstalar");
            if (!string.IsNullOrEmpty(options.Destino)) argumentos.Append(" -Destino ").Append(Comillas(options.Destino));
            if (!string.IsNullOrEmpty(options.Perfil)) argumentos.Append(" -Perfil ").Append(Comillas(options.Perfil));
            if (options.SinAccesos) argumentos.Append(" -SinAccesos");
            if (options.NoIniciar) argumentos.Append(" -NoIniciar");
            argumentos.Append(" -Resultado ").Append(Comillas(archivoResultado));

            ProcessStartInfo psi = new ProcessStartInfo(ps, argumentos.ToString());
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.WorkingDirectory = paquete;
            // Si el .exe se inicia desde PowerShell 7 u otro entorno, PSModulePath puede
            // apuntar a módulos incompatibles con Windows PowerShell 5.1. Sin la variable,
            // Windows PowerShell reconstruye su ruta de módulos estándar.
            try { psi.EnvironmentVariables.Remove("PSModulePath"); } catch { }

            RunResult resultado = new RunResult();
            using (Process proceso = new Process())
            {
                proceso.StartInfo = psi;
                proceso.Start();
                Task<string> salida = proceso.StandardOutput.ReadToEndAsync();
                Task<string> errores = proceso.StandardError.ReadToEndAsync();
                if (!proceso.WaitForExit(300000))
                {
                    try { proceso.Kill(); } catch { }
                    resultado.ExitCode = 1;
                    resultado.Ok = false;
                    resultado.Message = "La operación tardó demasiado y se canceló.";
                    return resultado;
                }
                resultado.ExitCode = proceso.ExitCode;
                try { resultado.StdOut = salida.Result ?? ""; } catch { }
                try { resultado.StdErr = errores.Result ?? ""; } catch { }
            }

            if (File.Exists(archivoResultado))
            {
                try
                {
                    string json = File.ReadAllText(archivoResultado, Encoding.UTF8);
                    JavaScriptSerializer serializador = new JavaScriptSerializer();
                    Dictionary<string, object> datos = serializador.Deserialize<Dictionary<string, object>>(json);
                    if (datos != null)
                    {
                        resultado.Ok = LeerBool(datos, "ok");
                        resultado.Action = LeerTexto(datos, "accion");
                        resultado.Message = LeerTexto(datos, "mensaje");
                        resultado.Destino = LeerTexto(datos, "destino");
                        resultado.Perfil = LeerTexto(datos, "perfil");
                        resultado.Version = LeerTexto(datos, "version");
                        resultado.VersionAnterior = LeerTexto(datos, "versionAnterior");
                        resultado.Iniciado = LeerBool(datos, "iniciado");
                        object avisosObj;
                        if (datos.TryGetValue("avisos", out avisosObj) && avisosObj is object[])
                        {
                            foreach (object a in (object[])avisosObj)
                            {
                                if (a != null) resultado.Avisos.Add(Convert.ToString(a));
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    resultado.Ok = false;
                    if (string.IsNullOrEmpty(resultado.Message)) resultado.Message = "No se pudo leer el resultado del instalador: " + ex.Message;
                }
            }
            if (resultado.ExitCode != 0) resultado.Ok = false;
            if (!resultado.Ok && string.IsNullOrEmpty(resultado.Message))
            {
                string detalle = (resultado.StdErr + "\n" + resultado.StdOut).Trim();
                resultado.Message = detalle.Length > 0 ? detalle : "El instalador terminó con código " + resultado.ExitCode + ".";
            }
            return resultado;
        }

        private static bool LeerBool(Dictionary<string, object> datos, string clave)
        {
            object v;
            if (!datos.TryGetValue(clave, out v) || v == null) return false;
            try { return Convert.ToBoolean(v); } catch { return false; }
        }

        private static string LeerTexto(Dictionary<string, object> datos, string clave)
        {
            object v;
            if (!datos.TryGetValue(clave, out v) || v == null) return "";
            return Convert.ToString(v);
        }

        public static string GetDefaultDestino()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "OpenBook", "App");
        }

        public static string GetDefaultPerfil()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "OpenBook", "PerfilNavegador");
        }

        public static string GetInstalledVersion(string destino)
        {
            try
            {
                string marcador = Path.Combine(destino, ".openbook-install.json");
                if (!File.Exists(marcador)) return "";
                string texto = File.ReadAllText(marcador, Encoding.UTF8);
                Match m = Regex.Match(texto, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : "";
            }
            catch { return ""; }
        }
    }
}
